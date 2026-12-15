import type { ItemData } from "../../../data/pokeapi.js";
import { fetchItemsData } from "../../../data/pokeapi.js";
import { hangulIncludes } from "../../../utils/hangul.js";
import { getPokemonWikiUrl } from "../../../utils/pokemon-wiki.js";

export async function renderItemList(container: HTMLElement): Promise<() => void> {
    container.innerHTML = `<div style="padding:40px; text-align:center;">아이템 데이터를 불러오는 중입니다...</div>`;

    try {
        const fullData = await fetchItemsData();
        let filteredData = fullData;
        let pagedData: ItemData[] = [];
        const ITEMS_PER_PAGE = 60; // 2, 3, 4, 5, 6열 그리드 모두에 자연스럽게 대응 가능한 수치
        let searchTerm = "";

        container.innerHTML = `
            <div style="margin-bottom: 20px; background: rgba(0,0,0,0.05); padding: 15px; border-radius: 8px;">
                <input type="text" id="item-search" placeholder="아이템 이름 검색 (한글/영문)" style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 1rem; box-sizing: border-box;" />
            </div>
            <div id="item-list" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 10px;"></div>
            <div id="load-more-container" style="text-align: center; margin-top: 20px; display: none;">
                <button id="btn-load-more" style="background: var(--primary-color, #1976d2); color: #fff; border:none; padding: 10px 20px; border-radius: 20px; font-weight: bold; cursor: pointer;">더 보기</button>
            </div>
        `;

        const listEl = container.querySelector("#item-list")!;
        const searchInput = container.querySelector("#item-search") as HTMLInputElement;
        const btnLoadMore = container.querySelector("#btn-load-more") as HTMLButtonElement;

        const createItemHTML = (i: ItemData) => {
            const wikiUrl = getPokemonWikiUrl("item", i.nameKo, i.nameEn);
            return `
            <div class="item-card" style="background: var(--card-bg, #fff); border-radius: 8px; padding: 12px; box-shadow: 0 2px 4px rgba(0,0,0,0.05); display: flex; gap: 12px; align-items: flex-start;">
                <img src="/sprites/items/${i.nameEn}.webp" alt="${i.nameKo}" style="width: 32px; height: 32px; image-rendering: pixelated; background: rgba(0,0,0,0.03); border-radius: 4px;" onerror="this.src='data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiI+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiBmaWxsPSIjZWVlIi8+PC9zdmc+'" />
                <div style="flex: 1;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; gap: 6px;">
                        <span style="font-weight: bold; font-size: 1rem; color: var(--primary-color);">${i.nameKo}</span>
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span style="font-size: 0.7rem; color: #aaa;">ID: ${i.id}</span>
                            ${wikiUrl ? `<a href="${wikiUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block; padding:3px 8px; background:#00a495; color:#fff; text-decoration:none; border-radius:6px; font-size:0.7rem; font-weight:bold;">포켓몬 위키</a>` : ""}
                        </div>
                    </div>
                    <div style="font-size: 0.85rem; color: #333; line-height: 1.4; background: rgba(var(--primary-rgb), 0.05); padding: 8px; border-radius: 6px;">
                        ${i.flavorText || i.effect || "설명이 없습니다."}
                    </div>
                    ${
                        i.effect && i.flavorText
                            ? `
                        <details style="font-size: 0.7rem; color: #777; cursor: pointer; margin-top: 5px;">
                            <summary>상세 효과 (Technical)</summary>
                            <div style="padding: 4px; border-top: 1px dashed #ddd; margin-top: 4px;">${i.effect}</div>
                        </details>
                    `
                            : ""
                    }
                </div>
            </div>
        `;
        };

        const updateList = () => {
            filteredData = fullData.filter((i) => !searchTerm || hangulIncludes(i.searchKey, searchTerm));
            pagedData = filteredData.slice(0, ITEMS_PER_PAGE);
            listEl.innerHTML = pagedData.map(createItemHTML).join("");
            (container.querySelector("#load-more-container") as HTMLElement).style.display =
                pagedData.length < filteredData.length ? "block" : "none";
        };

        searchInput.addEventListener("input", (e) => {
            searchTerm = (e.target as HTMLInputElement).value;
            updateList();
        });
        btnLoadMore.addEventListener("click", () => {
            const next = filteredData.slice(pagedData.length, pagedData.length + ITEMS_PER_PAGE);
            pagedData.push(...next);
            listEl.insertAdjacentHTML("beforeend", next.map(createItemHTML).join(""));
            (container.querySelector("#load-more-container") as HTMLElement).style.display =
                pagedData.length < filteredData.length ? "block" : "none";
        });

        updateList();
    } catch (err) {
        container.innerHTML = `<p>로드 실패: ${err}</p>`;
    }
    return () => {};
}
