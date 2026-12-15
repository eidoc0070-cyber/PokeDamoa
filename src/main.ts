import "./style.css";
import { initApp } from "./app.js";
import { getLoadedData } from "./data/pokeapi.js";
import { globalStore } from "./state/store.js";
import * as Hangul from "./utils/hangul.js";
import * as PokemonMath from "./utils/pokemon-math.js";

// 개발 및 디버깅 편의를 위해 전역 객체 노출
window.PokeApp = {
    store: globalStore,
    math: PokemonMath,
    hangul: Hangul,
    data: getLoadedData,
};

const rootElement = document.querySelector<HTMLDivElement>("#app");
if (rootElement) {
    initApp(rootElement);
} else {
    console.error("Root element #app not found!");
}

// PWA 설치 프로모션 지원을 위한 beforeinstallprompt 이벤트 처리
window.addEventListener("beforeinstallprompt", (e) => {
    // 브라우저의 기본 설치 배너/다이얼로그 노출 방지
    e.preventDefault();
    // 이벤트를 저장해 두었다가 나중에 트리거할 때 사용
    window.deferredPrompt = e;

    // 상태 변경 알림 이벤트 발생 (UI 컴포넌트가 감지할 수 있도록)
    window.dispatchEvent(new CustomEvent("pwa-installable"));
    console.log("PWA 설치 준비 완료 (beforeinstallprompt 이벤트 감지됨)");
});

window.addEventListener("appinstalled", () => {
    // 설치가 완료되면 저장해둔 프로프트 초기화
    window.deferredPrompt = null;
    window.dispatchEvent(new CustomEvent("pwa-installed"));
    console.log("PWA가 성공적으로 설치되었습니다.");
});

// 서비스 워커 등록 (프로덕션 전용 - 개발 환경 HMR 및 모듈 캐시 간섭 방지)
if ("serviceWorker" in navigator) {
    if (import.meta.env.PROD) {
        window.addEventListener("load", async () => {
            let refreshing = false;
            navigator.serviceWorker.addEventListener("controllerchange", () => {
                if (!refreshing) {
                    refreshing = true;
                    window.location.reload();
                }
            });

            const promptedWorkers = new WeakSet<ServiceWorker>();
            const promptUpdate = (worker: ServiceWorker) => {
                if (promptedWorkers.has(worker)) return;
                promptedWorkers.add(worker);
                if (confirm("새로운 버전이 준비되었습니다. 지금 업데이트하시겠습니까?")) {
                    worker.postMessage({ type: "SKIP_WAITING" });
                }
            };

            try {
                const registration = await navigator.serviceWorker.register("/sw.js", {
                    updateViaCache: "none",
                });
                console.log("Service Worker 등록 성공:", registration.scope);

                // 이미 대기 중인 새 버전이 있으면 즉시 안내
                if (registration.waiting && navigator.serviceWorker.controller) {
                    promptUpdate(registration.waiting);
                }

                // 새 버전 다운로드 감지
                registration.addEventListener("updatefound", () => {
                    const newWorker = registration.installing;
                    if (!newWorker) return;

                    newWorker.addEventListener("statechange", () => {
                        if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                            promptUpdate(newWorker);
                        }
                    });
                });
            } catch (err) {
                console.error("Service Worker 등록 실패:", err);
            }
        });
    } else {
        navigator.serviceWorker.getRegistrations().then((registrations) => {
            for (const registration of registrations) {
                registration.unregister();
            }
        });
    }
}
