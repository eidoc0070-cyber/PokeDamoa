import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

const SHELL_EXCLUDE_PREFIXES = ["data/", "sprites/"];
const SHELL_EXCLUDE_FILES = new Set([
    "sw.js",
    "version.json",
    "og-image.jpg",
    "_redirects",
    "index.html",
]);

function collectShellFiles(dir: string, baseDir = dir): string[] {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        const relPath = path.relative(baseDir, fullPath).replace(/\\/g, "/");

        if (entry.isDirectory()) {
            if (SHELL_EXCLUDE_PREFIXES.some((prefix) => `${relPath}/`.startsWith(prefix))) {
                continue;
            }
            results.push(...collectShellFiles(fullPath, baseDir));
        } else {
            if (SHELL_EXCLUDE_FILES.has(relPath) || relPath.endsWith("-test.json") || relPath.endsWith(".map")) {
                continue;
            }
            results.push(relPath);
        }
    }
    return results;
}

function pwaSwManifestPlugin(): Plugin {
    return {
        name: "pokedamoa-sw-manifest",
        apply: "build",
        closeBundle() {
            const distDir = path.resolve(import.meta.dirname, "dist");
            const swPath = path.join(distDir, "sw.js");
            if (!fs.existsSync(swPath)) return;

            const shellFiles = collectShellFiles(distDir).sort();
            const precacheUrls = ["/"];
            for (const relPath of shellFiles) {
                precacheUrls.push(`/${relPath}`);
            }

            const swSource = fs.readFileSync(swPath, "utf-8");
            const hasher = crypto.createHash("sha256");
            hasher.update(swSource);
            for (const relPath of shellFiles) {
                hasher.update(relPath);
                hasher.update(fs.readFileSync(path.join(distDir, relPath)));
            }

            const buildHash = hasher.digest("hex").slice(0, 12);
            const shellCacheName = `pokedamoa-shell-${buildHash}`;

            if (!swSource.includes("'__SHELL_CACHE_NAME__'")) {
                throw new Error("sw.js에서 '__SHELL_CACHE_NAME__' 플레이스홀더를 찾을 수 없습니다.");
            }
            const precachePattern = /const PRECACHE_URLS = \[[\s\S]*?\];/;
            if (!precachePattern.test(swSource)) {
                throw new Error("sw.js에서 PRECACHE_URLS 정의를 찾을 수 없습니다.");
            }

            const injectedSw = swSource
                .replace("'__SHELL_CACHE_NAME__'", JSON.stringify(shellCacheName))
                .replace(precachePattern, `const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};`);

            fs.writeFileSync(swPath, injectedSw, "utf-8");
        },
    };
}

export default defineConfig({
    plugins: [pwaSwManifestPlugin()],
    server: {
        watch: {
            // data-source 폴더(스프라이트 원본 등 62,000+ 파일)를 watch 대상에서 제외.
            // 이 폴더는 빌드 스크립트의 입력 소스일 뿐, 실시간 HMR이 필요 없습니다.
            ignored: ["**/data-source/**", "**/node_modules/**", "**/.git/**"],
        },
    },
    resolve: {
        alias: {
            "@": `${import.meta.dirname}/src`,
        },
    },
});
