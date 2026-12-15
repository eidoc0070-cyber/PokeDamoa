import { describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vm from "node:vm";

interface MockCacheStore {
    entries: Map<string, Response>;
}

function createMockCacheStorage(initial: Record<string, Record<string, Response>> = {}) {
    const stores = new Map<string, MockCacheStore>();

    for (const [cacheName, entries] of Object.entries(initial)) {
        const map = new Map<string, Response>();
        for (const [url, res] of Object.entries(entries)) {
            map.set(url, res);
        }
        stores.set(cacheName, { entries: map });
    }

    const toKey = (req: Request | string) => (typeof req === "string" ? req : req.url);
    const normalizeKey = (req: Request | string) => {
        const raw = toKey(req);
        try {
            return new URL(raw, "https://pokedamoa.pages.dev").href;
        } catch {
            return raw;
        }
    };

    const wrapCache = (store: MockCacheStore) => ({
        async match(req: Request | string) {
            const key = normalizeKey(req);
            const found = store.entries.get(key);
            return found ? found.clone() : undefined;
        },
        async put(req: Request | string, res: Response) {
            store.entries.set(normalizeKey(req), res.clone());
        },
        async addAll(urls: string[]) {
            for (const u of urls) {
                const full = normalizeKey(u);
                store.entries.set(full, new Response(`cached:${u}`, { status: 200 }));
            }
        },
        async keys() {
            return Array.from(store.entries.keys()).map((u) => new Request(u));
        },
    });

    const api = {
        async has(name: string) {
            return stores.has(name);
        },
        async open(name: string) {
            let store = stores.get(name);
            if (!store) {
                store = { entries: new Map() };
                stores.set(name, store);
            }
            return wrapCache(store);
        },
        async keys() {
            return Array.from(stores.keys());
        },
        async delete(name: string) {
            return stores.delete(name);
        },
        async match(req: Request | string) {
            for (const store of stores.values()) {
                const hit = await wrapCache(store).match(req);
                if (hit) return hit;
            }
            return undefined;
        },
    };

    return { api, stores };
}

function loadSwSandbox(options?: {
    initialCaches?: Record<string, Record<string, Response>>;
    fetchImpl?: (req: Request | string, init?: RequestInit) => Promise<Response>;
}) {
    const swPath = path.resolve(import.meta.dirname, "../../public/sw.js");
    const swCode = fs.readFileSync(swPath, "utf-8").replace("'__SHELL_CACHE_NAME__'", '"pokedamoa-shell-test123"');

    const { api: cachesApi, stores } = createMockCacheStorage(options?.initialCaches);
    const listeners = new Map<string, Array<(event: any) => void>>();
    let skipWaitingCalls = 0;
    let claimCalls = 0;

    const selfObj: any = {
        location: new URL("https://pokedamoa.pages.dev/sw.js"),
        addEventListener(type: string, cb: (event: any) => void) {
            const list = listeners.get(type) ?? [];
            list.push(cb);
            listeners.set(type, list);
        },
        skipWaiting() {
            skipWaitingCalls++;
            return Promise.resolve();
        },
        clients: {
            claim() {
                claimCalls++;
                return Promise.resolve();
            },
        },
    };

    const fetchFn = options?.fetchImpl ?? (async () => new Response("network", { status: 200 }));

    const context = vm.createContext({
        self: selfObj,
        caches: cachesApi,
        fetch: fetchFn,
        URL,
        Request,
        Response,
        Headers,
        Promise,
    });

    vm.runInContext(swCode, context);

    const dispatchExtendable = async (type: string, extra: Record<string, any> = {}) => {
        const waitPromises: Promise<unknown>[] = [];
        const event = {
            ...extra,
            waitUntil(p: Promise<unknown>) {
                waitPromises.push(p);
            },
        };
        for (const cb of listeners.get(type) ?? []) {
            cb(event);
        }
        await Promise.all(waitPromises);
    };

    const dispatchFetch = async (request: Request): Promise<Response | null> => {
        let responsePromise: Promise<Response> | null = null;
        const event = {
            request,
            respondWith(p: Promise<Response> | Response) {
                responsePromise = Promise.resolve(p);
            },
        };
        for (const cb of listeners.get("fetch") ?? []) {
            cb(event);
        }
        return responsePromise ? await responsePromise : null;
    };

    return {
        stores,
        dispatchExtendable,
        dispatchFetch,
        getSkipWaitingCalls: () => skipWaitingCalls,
        getClaimCalls: () => claimCalls,
    };
}

describe("Service Worker (public/sw.js) 캐싱 및 마이그레이션 동작", () => {
    it("install 단계에서는 skipWaiting을 호출하지 않고 SKIP_WAITING 메시지에서만 호출한다", async () => {
        const sw = loadSwSandbox();

        await sw.dispatchExtendable("install");
        expect(sw.getSkipWaitingCalls()).toBe(0);
        expect(sw.stores.has("pokedamoa-shell-test123")).toBe(true);

        await sw.dispatchExtendable("message", { data: { type: "SKIP_WAITING" } });
        expect(sw.getSkipWaitingCalls()).toBe(1);
    });

    it("activate 시 pokedamoa-v1의 스프라이트·데이터를 이관하고 구 캐시 및 구 셸 캐시만 삭제한다", async () => {
        const sw = loadSwSandbox({
            initialCaches: {
                "pokedamoa-v1": {
                    "https://pokedamoa.pages.dev/": new Response("old-html", { status: 200 }),
                    "https://pokedamoa.pages.dev/version.json": new Response('{"version":1}', { status: 200 }),
                    "https://pokedamoa.pages.dev/data/statuses-data.json": new Response('{"burn":{}}', { status: 200 }),
                    "https://pokedamoa.pages.dev/sprites/pokemon/25.webp": new Response("pika-webp", { status: 200 }),
                },
                "pokedamoa-shell-old000": {
                    "https://pokedamoa.pages.dev/index.html": new Response("old-shell", { status: 200 }),
                },
            },
        });

        await sw.dispatchExtendable("install");
        await sw.dispatchExtendable("activate");

        expect(sw.getClaimCalls()).toBe(1);
        expect(sw.stores.has("pokedamoa-v1")).toBe(false);
        expect(sw.stores.has("pokedamoa-shell-old000")).toBe(false);
        expect(sw.stores.has("pokedamoa-shell-test123")).toBe(true);

        // 마이그레이션된 스프라이트 및 데이터 확인
        const spriteRes = sw.stores
            .get("pokedamoa-sprites-v1")
            ?.entries.get("https://pokedamoa.pages.dev/sprites/pokemon/25.webp");
        expect(spriteRes).toBeDefined();
        expect(await spriteRes?.text()).toBe("pika-webp");

        const dataRes = sw.stores
            .get("pokedamoa-data-v1")
            ?.entries.get("https://pokedamoa.pages.dev/data/statuses-data.json");
        expect(dataRes).toBeDefined();
        expect(await dataRes?.text()).toBe('{"burn":{}}');

        // 구버전 /version.json은 DATA_CACHE로 이관되지 않음
        expect(sw.stores.get("pokedamoa-data-v1")?.entries.has("https://pokedamoa.pages.dev/version.json")).toBe(false);
    });

    it("version.json 및 /data/*.json은 Network-First로 동작하고 오프라인 시 캐시 폴백한다", async () => {
        let online = true;
        let serverVersion = 200;

        const sw = loadSwSandbox({
            initialCaches: {
                "pokedamoa-data-v1": {
                    "https://pokedamoa.pages.dev/version.json": new Response('{"version":100}', { status: 200 }),
                },
            },
            fetchImpl: async () => {
                if (!online) throw new Error("Network offline");
                return new Response(JSON.stringify({ version: serverVersion }), { status: 200 });
            },
        });

        // 온라인 시 캐시가 있더라도 최신 네트워크 응답 반환 + 캐시 갱신
        const res1 = await sw.dispatchFetch(new Request("https://pokedamoa.pages.dev/version.json"));
        expect(res1).not.toBeNull();
        expect(await res1!.json()).toEqual({ version: 200 });

        // 오프라인 전환 시 갱신된 캐시로 폴백
        online = false;
        serverVersion = 300;
        const res2 = await sw.dispatchFetch(new Request("https://pokedamoa.pages.dev/version.json"));
        expect(res2).not.toBeNull();
        expect(await res2!.json()).toEqual({ version: 200 });
    });

    it("스프라이트는 Cache-First로 동작하며 미캐시 오프라인 시 reject 없이 503을 반환한다", async () => {
        let fetchCount = 0;
        const sw = loadSwSandbox({
            initialCaches: {
                "pokedamoa-sprites-v1": {
                    "https://pokedamoa.pages.dev/sprites/pokemon/1.webp": new Response("bulba", { status: 200 }),
                },
            },
            fetchImpl: async () => {
                fetchCount++;
                throw new Error("Offline");
            },
        });

        const hit = await sw.dispatchFetch(new Request("https://pokedamoa.pages.dev/sprites/pokemon/1.webp"));
        expect(await hit!.text()).toBe("bulba");
        expect(fetchCount).toBe(0);

        const miss = await sw.dispatchFetch(new Request("https://pokedamoa.pages.dev/sprites/pokemon/99999.webp"));
        expect(miss!.status).toBe(503);
    });

    it("네비게이션 요청은 SHELL_CACHE의 index.html을 반환하고, 비-http 요청은 무시한다", async () => {
        const sw = loadSwSandbox({
            fetchImpl: async () => {
                throw new Error("Offline");
            },
        });
        await sw.dispatchExtendable("install");

        const navReq = new Request("https://pokedamoa.pages.dev/pokedex");
        Object.defineProperty(navReq, "mode", { value: "navigate", configurable: true });
        const navRes = await sw.dispatchFetch(navReq);
        expect(navRes).not.toBeNull();
        expect(navRes!.status).toBe(200);
        expect(await navRes!.text()).toBe("cached:/index.html");

        const extRes = await sw.dispatchFetch(new Request("chrome-extension://abcdef/script.js"));
        expect(extRes).toBeNull();

        const fontRes = await sw.dispatchFetch(new Request("https://fonts.googleapis.com/css2?family=Inter"));
        expect(fontRes).not.toBeNull();
        expect(fontRes!.status).toBe(200);
    });
});
