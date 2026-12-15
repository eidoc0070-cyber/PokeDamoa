import type { PokemonType } from "../../data/constants.js";
import { getTypesForGenList, TYPE_COLORS, TYPE_NAMES_KO } from "../../data/constants.js";
import {
    ABILITY_EFFECT_DEFINITIONS,
    ATTACKER_EFFECT_DEFINITIONS,
    DEFENDER_EFFECT_DEFINITIONS,
    ITEM_EFFECT_DEFINITIONS,
} from "../../data/type-effects.js";
import { globalStore } from "../../state/store.js";
import {
    analyzeSlotDefense,
    analyzeSlotOffense,
    createDefaultSlot,
    formatMultiplierLabel,
    getActiveTypes,
    getGenAvailability,
    isTypeChangeEffect,
    isVirtualComboSlot,
    type TypeAnalysisSlot,
} from "./slot-logic.js";

const TYPE_CALC_SCOPED_CSS = `
<style>
.type-calc-container { display: flex; flex-direction: column; gap: 14px; }
.type-calc-header { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.type-calc-gen-badge {
    background: #e3f2fd; color: #1976d2; padding: 4px 10px;
    border-radius: 20px; font-size: 0.82rem; font-weight: 700; border: 1px solid #bbdefb; white-space: nowrap;
}
.type-calc-grid-4 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.type-calc-section-title { font-size: 0.9rem; font-weight: 700; margin: 0 0 6px 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.type-calc-badge-virtual {
    background: #fff3e0; color: #e65100; border: 1px solid #ffcc80;
    font-size: 0.72rem; font-weight: 700; padding: 2px 7px; border-radius: 10px;
}
.type-calc-notice { font-size: 0.78rem; color: var(--text-muted, #6c757d); margin: 4px 0 0 0; line-height: 1.4; }
.type-calc-notice-warn { color: #d84315; }
.type-calc-btn-sm {
    padding: 6px 10px; font-size: 0.8rem; border-radius: 8px; border: 1px solid var(--border-color, #ddd);
    background: var(--surface-color, #fff); color: var(--text-color, #1a1a1a); cursor: pointer; font-weight: 600;
}
.type-calc-details-toggle {
    width: 100%; display: flex; justify-content: space-between; align-items: center;
    padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border-color, #e0e0e0);
    background: rgba(0,0,0,0.02); color: var(--text-color, #1a1a1a); font-weight: 600; font-size: 0.88rem; cursor: pointer;
}
.type-calc-details-body {
    margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border-color, #eee);
    display: flex; flex-direction: column; gap: 12px;
}
.type-calc-chip-list { display: flex; flex-wrap: wrap; gap: 6px; }
.type-calc-chip-toggle {
    display: inline-flex; align-items: center; gap: 4px; padding: 5px 9px;
    border-radius: 14px; border: 1px solid var(--border-color, #ccc);
    font-size: 0.78rem; cursor: pointer; user-select: none; background: var(--surface-color, #fff);
}
.type-calc-chip-toggle.disabled { opacity: 0.45; cursor: not-allowed; }
.type-calc-type-pill {
    display: inline-block; color: #fff; padding: 4px 8px; border-radius: 6px;
    font-size: 0.82rem; font-weight: 600; margin: 2px 4px 2px 0; text-shadow: 0 1px 1px rgba(0,0,0,0.45);
}
.type-calc-row { display: grid; grid-template-columns: 82px 1fr; gap: 8px; align-items: start; padding: 6px 0; border-bottom: 1px solid var(--border-color, #f0f0f0); }
.type-calc-row:last-child { border-bottom: none; }
.type-calc-mult { font-weight: 700; font-size: 0.92rem; text-align: right; padding-top: 4px; }
.type-calc-reason-tag {
    display: inline-block; font-size: 0.75rem; padding: 2px 7px; border-radius: 8px; margin: 2px 4px 2px 0;
}
.type-calc-reason-applied { background: #e8f5e9; color: #2e7d32; border: 1px solid #c8e6c9; }
.type-calc-reason-ignored { background: #fbe9e7; color: #c62828; border: 1px solid #ffccbc; }
</style>
`;

export function renderTypeCalculator(container: HTMLElement): () => void {
    // 6단계 확장을 위해 처음부터 슬롯 배열(길이 1)로 관리
    const slots: TypeAnalysisSlot[] = [createDefaultSlot("slot-1")];

    const renderTypeOptions = (availableTypes: readonly PokemonType[], selected: PokemonType | "none") => `
        <option value="none">선택 안함</option>
        ${availableTypes
            .map((t) => `<option value="${t}" ${selected === t ? "selected" : ""}>${TYPE_NAMES_KO[t]}</option>`)
            .join("")}
    `;

    const renderTypePills = (types: readonly PokemonType[]) => {
        if (types.length === 0) return '<span class="type-calc-notice">-</span>';
        return types
            .map(
                (t) =>
                    `<span class="type-calc-type-pill" style="background-color:${TYPE_COLORS[t]};">${TYPE_NAMES_KO[t]}</span>`,
            )
            .join("");
    };

    const mountBaseLayout = () => {
        container.innerHTML = `
            ${TYPE_CALC_SCOPED_CSS}
            <div class="type-calc-container">
                <div class="type-calc-header">
                    <h2 style="margin:0; font-size:1.2rem;">타입 상성 계산기</h2>
                    <span id="type-calc-gen-badge" class="type-calc-gen-badge"></span>
                </div>
                <div id="type-calc-slots"></div>
                <div id="type-calc-results"></div>
            </div>
        `;
    };

    const renderSlotCard = (slot: TypeAnalysisSlot, gen: number | "champions") => {
        const availableTypes = getTypesForGenList(gen);
        const genAvail = getGenAvailability(gen);
        const isVirtual = isVirtualComboSlot(slot, availableTypes);

        const teraDisabled = !genAvail.isTerastalSupported || isVirtual;
        const abilityDisabled = !genAvail.isAbilitySupported;

        return `
            <div class="card" data-slot-id="${slot.id}" style="margin-bottom:0;">
                <div style="margin-bottom:12px;">
                    <div class="type-calc-section-title">
                        <span>방어 고유 타입 (최대 2개 권장)</span>
                        ${isVirtual ? '<span class="type-calc-badge-virtual">가상 조합</span>' : ""}
                    </div>
                    <div class="type-calc-grid-4">
                        ${slot.defenseTypes
                            .map(
                                (t, idx) => `
                            <select class="form-control" data-slot-id="${slot.id}" data-role="defense-type" data-index="${idx}" aria-label="고유 타입 ${idx + 1}">
                                ${renderTypeOptions(availableTypes, t)}
                            </select>
                        `,
                            )
                            .join("")}
                    </div>
                    ${
                        isVirtual
                            ? '<p class="type-calc-notice type-calc-notice-warn">고유 타입 3개 이상은 가상 조합으로, 테라스탈 및 타입 변경·추가 효과가 비활성화됩니다.</p>'
                            : ""
                    }
                </div>

                <div style="margin-bottom:12px;">
                    <div class="type-calc-section-title" style="justify-content:space-between;">
                        <span>공격 기술 타입 (최대 4개)</span>
                        <button type="button" class="type-calc-btn-sm" data-slot-id="${slot.id}" data-action="copy-defense-to-moves">
                            고유 타입을 기술 타입으로 복사
                        </button>
                    </div>
                    <div class="type-calc-grid-4">
                        ${slot.moveTypes
                            .map(
                                (t, idx) => `
                            <select class="form-control" data-slot-id="${slot.id}" data-role="move-type" data-index="${idx}" aria-label="기술 타입 ${idx + 1}">
                                ${renderTypeOptions(availableTypes, t)}
                            </select>
                        `,
                            )
                            .join("")}
                    </div>
                </div>

                <button type="button" class="type-calc-details-toggle" data-slot-id="${slot.id}" data-action="toggle-details" aria-expanded="${slot.isExpanded}">
                    <span>세부 효과 설정 (테라스탈·특성·도구·효과)</span>
                    <span>${slot.isExpanded ? "▲" : "▼"}</span>
                </button>

                <div class="type-calc-details-body" data-role="details-body" style="display:${slot.isExpanded ? "flex" : "none"};">
                    <p class="type-calc-notice" style="margin:0;">효과 데이터는 9세대 규칙 기준입니다.</p>

                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="${slot.id}-tera">테라스탈 (방어·STAB)</label>
                        <select id="${slot.id}-tera" class="form-control" data-slot-id="${slot.id}" data-role="tera-type" ${teraDisabled ? "disabled" : ""}>
                            <option value="">사용 안함</option>
                            ${availableTypes
                                .map(
                                    (t) =>
                                        `<option value="${t}" ${slot.teraType === t ? "selected" : ""}>${TYPE_NAMES_KO[t]} 테라스탈</option>`,
                                )
                                .join("")}
                            <option value="stellar" ${slot.teraType === "stellar" ? "selected" : ""}>스텔라 (1회성 부스트 미지원)</option>
                        </select>
                        ${
                            !genAvail.isTerastalSupported
                                ? '<p class="type-calc-notice">9세대 규칙 기준: 현재 세대에서는 테라스탈을 사용할 수 없습니다.</p>'
                                : isVirtual
                                  ? '<p class="type-calc-notice type-calc-notice-warn">가상 조합(고유 타입 3개 이상)에서는 테라스탈이 비활성화됩니다.</p>'
                                  : ""
                        }
                    </div>

                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="${slot.id}-ability">방어자 특성 (타입 영향 특성)</label>
                        <select id="${slot.id}-ability" class="form-control" data-slot-id="${slot.id}" data-role="defender-ability" ${abilityDisabled ? "disabled" : ""}>
                            <option value="">선택 안함</option>
                            ${Object.values(ABILITY_EFFECT_DEFINITIONS)
                                .map(
                                    (a) =>
                                        `<option value="${a.name}" ${slot.defenderAbility === a.name ? "selected" : ""}>${a.nameKo}</option>`,
                                )
                                .join("")}
                        </select>
                        ${
                            !genAvail.isAbilitySupported
                                ? '<p class="type-calc-notice">9세대 규칙 기준: 3세대 이상에서만 특성이 활성화됩니다.</p>'
                                : ""
                        }
                    </div>

                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="${slot.id}-item">방어자 도구</label>
                        <select id="${slot.id}-item" class="form-control" data-slot-id="${slot.id}" data-role="defender-item">
                            <option value="">선택 안함</option>
                            ${Object.values(ITEM_EFFECT_DEFINITIONS)
                                .map(
                                    (item) =>
                                        `<option value="${item.name}" ${slot.defenderItem === item.name ? "selected" : ""}>${item.nameKo}</option>`,
                                )
                                .join("")}
                        </select>
                    </div>

                    <div>
                        <div class="form-label">방어자 적용 효과</div>
                        <div class="type-calc-chip-list">
                            ${Object.values(DEFENDER_EFFECT_DEFINITIONS)
                                .map((eff) => {
                                    const disabled = isVirtual && isTypeChangeEffect(eff.name);
                                    const checked = slot.defenderEffects.includes(eff.name);
                                    return `
                                    <label class="type-calc-chip-toggle ${disabled ? "disabled" : ""}">
                                        <input type="checkbox" data-slot-id="${slot.id}" data-role="defender-effect" value="${eff.name}" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""} />
                                        <span>${eff.nameKo}</span>
                                    </label>
                                `;
                                })
                                .join("")}
                        </div>
                    </div>

                    <div>
                        <div class="form-label">공격자 효과 (공격 범위·무효 해제)</div>
                        <div class="type-calc-chip-list">
                            ${Object.values(ATTACKER_EFFECT_DEFINITIONS)
                                .map((eff) => {
                                    const checked = slot.attackerEffects.includes(eff.name);
                                    return `
                                    <label class="type-calc-chip-toggle">
                                        <input type="checkbox" data-slot-id="${slot.id}" data-role="attacker-effect" value="${eff.name}" ${checked ? "checked" : ""} />
                                        <span>${eff.nameKo}</span>
                                    </label>
                                `;
                                })
                                .join("")}
                        </div>
                    </div>
                </div>
            </div>
        `;
    };

    const renderResults = () => {
        const resultsEl = container.querySelector<HTMLDivElement>("#type-calc-results");
        if (!resultsEl) return;

        const gen = globalStore.getState().generation;
        const slot = slots[0];
        if (!slot) return;

        const defAnalysis = analyzeSlotDefense(slot, gen);
        const offAnalysis = analyzeSlotOffense(slot, gen);

        const defenseHtml = !defAnalysis
            ? `<div class="card"><h3 class="card-title">방어 상성</h3><p class="type-calc-notice">방어 고유 타입을 1개 이상 선택해주세요.</p></div>`
            : `
            <div class="card">
                <h3 class="card-title" style="color:#d32f2f;">
                    방어 상성 (받는 데미지)
                    ${defAnalysis.isVirtualCombo ? '<span class="type-calc-badge-virtual">가상 조합</span>' : ""}
                </h3>
                <div style="margin-bottom:8px;">
                    <span class="type-calc-notice">적용 방어 타입: </span>
                    ${renderTypePills(defAnalysis.effectiveDefenderTypes)}
                </div>
                ${
                    defAnalysis.groups.length === 0
                        ? '<p class="type-calc-notice">모든 공격 타입이 1배로 들어옵니다.</p>'
                        : defAnalysis.groups
                              .map(
                                  (g) => `
                        <div class="type-calc-row">
                            <div class="type-calc-mult" style="color:${g.multiplier > 1 ? "#d32f2f" : g.multiplier === 0 ? "#6c757d" : "#2e7d32"};">
                                ${g.label}
                            </div>
                            <div>${renderTypePills(g.attackTypes)}</div>
                        </div>
                    `,
                              )
                              .join("")
                }
                ${
                    defAnalysis.hasEffectChanges
                        ? `
                    <details style="margin-top:10px; border-top:1px solid var(--border-color, #eee); padding-top:8px;">
                        <summary style="cursor:pointer; font-size:0.85rem; font-weight:600;">효과 적용 전/후 비교</summary>
                        <div style="margin-top:8px;">
                            <div style="margin-bottom:6px;">
                                ${defAnalysis.reasons
                                    .map(
                                        (r) =>
                                            `<span class="type-calc-reason-tag ${r.status === "applied" ? "type-calc-reason-applied" : "type-calc-reason-ignored"}">${r.labelKo}: ${r.detail}</span>`,
                                    )
                                    .join("")}
                            </div>
                            ${
                                defAnalysis.changedMatchups.length === 0
                                    ? '<p class="type-calc-notice">배율이 달라진 공격 타입은 없습니다.</p>'
                                    : defAnalysis.changedMatchups
                                          .map(
                                              (c) =>
                                                  `<div style="font-size:0.82rem; padding:2px 0;">${TYPE_NAMES_KO[c.attackType]}: ${formatMultiplierLabel(c.before)} → <strong>${formatMultiplierLabel(c.after)}</strong></div>`,
                                          )
                                          .join("")
                            }
                        </div>
                    </details>
                `
                        : ""
                }
            </div>
        `;

        const offenseHtml = !offAnalysis
            ? `<div class="card"><h3 class="card-title" style="color:#1976d2;">공격 범위 (주는 데미지)</h3><p class="type-calc-notice">기술 타입을 1개 이상 선택하거나 "고유 타입을 기술 타입으로 복사" 버튼을 눌러주세요.</p></div>`
            : `
            <div class="card">
                <h3 class="card-title" style="color:#1976d2;">공격 범위 (단일 타입 방어자 기준)</h3>
                <div style="margin-bottom:10px;">
                    <div class="type-calc-notice" style="margin-bottom:4px;">기술별 자속 보정 (STAB)</div>
                    <div class="type-calc-chip-list">
                        ${offAnalysis.stabBadges
                            .map(
                                (b) => `
                            <span style="display:inline-flex; align-items:center; gap:4px; font-size:0.8rem; padding:3px 8px; border-radius:8px; border:1px solid var(--border-color, #ddd);">
                                <span class="type-calc-type-pill" style="background-color:${TYPE_COLORS[b.moveType]}; margin:0; padding:2px 6px; font-size:0.75rem;">${TYPE_NAMES_KO[b.moveType]}</span>
                                <strong>${b.stab.multiplier}배</strong>
                                ${!b.stab.supported ? '<span style="color:#e65100; font-size:0.72rem;">(스텔라 미지원)</span>' : ""}
                            </span>
                        `,
                            )
                            .join("")}
                    </div>
                </div>
                ${[
                    { label: "2배 이상", color: "#1976d2", types: offAnalysis.superEffective },
                    { label: "1배", color: "var(--text-color, #333)", types: offAnalysis.neutral },
                    { label: "1배 미만", color: "#888", types: offAnalysis.resisted },
                    { label: "무효 (0배)", color: "#c62828", types: offAnalysis.immune },
                ]
                    .filter((row) => row.types.length > 0)
                    .map(
                        (row) => `
                    <div class="type-calc-row">
                        <div class="type-calc-mult" style="color:${row.color};">${row.label}</div>
                        <div>${renderTypePills(row.types)}</div>
                    </div>
                `,
                    )
                    .join("")}
            </div>
        `;

        resultsEl.innerHTML = defenseHtml + offenseHtml;
    };

    const renderSlotsSection = () => {
        const gen = globalStore.getState().generation;
        const badgeEl = container.querySelector<HTMLSpanElement>("#type-calc-gen-badge");
        if (badgeEl) {
            badgeEl.textContent = `기준: ${gen === "champions" ? "Champions" : `${gen}세대`}`;
        }

        const slotsEl = container.querySelector<HTMLDivElement>("#type-calc-slots");
        if (slotsEl) {
            slotsEl.innerHTML = slots.map((slot) => renderSlotCard(slot, gen)).join("");
        }
    };

    const syncGenerationWithoutReset = () => {
        const gen = globalStore.getState().generation;
        const badgeEl = container.querySelector<HTMLSpanElement>("#type-calc-gen-badge");
        if (badgeEl) {
            badgeEl.textContent = `기준: ${gen === "champions" ? "Champions" : `${gen}세대`}`;
        }
        // 슬롯 카드의 세대별 옵션/비활성 상태만 갱신 (slots 배열 상태 및 펼침 상태 유지)
        renderSlotsSection();
        renderResults();
    };

    const handleInteraction = (e: Event) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;

        const actionEl = target.closest<HTMLElement>("[data-action]");
        if (actionEl && e.type === "click") {
            const slotId = actionEl.dataset.slotId;
            const slot = slots.find((s) => s.id === slotId);
            if (!slot) return;

            const action = actionEl.dataset.action;
            if (action === "toggle-details") {
                slot.isExpanded = !slot.isExpanded;
                const card = actionEl.closest(".card");
                const body = card?.querySelector<HTMLElement>('[data-role="details-body"]');
                const arrow = actionEl.querySelector("span:last-child");
                if (body) body.style.display = slot.isExpanded ? "flex" : "none";
                if (arrow) arrow.textContent = slot.isExpanded ? "▲" : "▼";
                actionEl.setAttribute("aria-expanded", String(slot.isExpanded));
                return;
            }

            if (action === "copy-defense-to-moves") {
                const availableTypes = getTypesForGenList(globalStore.getState().generation);
                const active = getActiveTypes(slot.defenseTypes, availableTypes);
                slot.moveTypes = [0, 1, 2, 3].map((i) => active[i] ?? "none");
                renderSlotsSection();
                renderResults();
                return;
            }
        }

        if (e.type !== "change") return;
        const inputEl = target as HTMLSelectElement | HTMLInputElement;
        const slotId = inputEl.dataset.slotId;
        const slot = slots.find((s) => s.id === slotId);
        if (!slot) return;

        const role = inputEl.dataset.role;
        if (role === "defense-type") {
            const idx = Number(inputEl.dataset.index);
            const prevVirtual = isVirtualComboSlot(slot, getTypesForGenList(globalStore.getState().generation));
            slot.defenseTypes[idx] = inputEl.value as PokemonType | "none";
            const nextVirtual = isVirtualComboSlot(slot, getTypesForGenList(globalStore.getState().generation));
            if (prevVirtual !== nextVirtual) {
                renderSlotsSection();
            }
            renderResults();
        } else if (role === "move-type") {
            const idx = Number(inputEl.dataset.index);
            slot.moveTypes[idx] = inputEl.value as PokemonType | "none";
            renderResults();
        } else if (role === "tera-type") {
            slot.teraType = (inputEl.value || null) as PokemonType | "stellar" | null;
            renderResults();
        } else if (role === "defender-ability") {
            slot.defenderAbility = inputEl.value || null;
            renderResults();
        } else if (role === "defender-item") {
            slot.defenderItem = inputEl.value || null;
            renderResults();
        } else if (role === "defender-effect") {
            const cb = inputEl as HTMLInputElement;
            if (cb.checked) {
                if (!slot.defenderEffects.includes(cb.value)) slot.defenderEffects.push(cb.value);
            } else {
                slot.defenderEffects = slot.defenderEffects.filter((v) => v !== cb.value);
            }
            renderResults();
        } else if (role === "attacker-effect") {
            const cb = inputEl as HTMLInputElement;
            if (cb.checked) {
                if (!slot.attackerEffects.includes(cb.value)) slot.attackerEffects.push(cb.value);
            } else {
                slot.attackerEffects = slot.attackerEffects.filter((v) => v !== cb.value);
            }
            renderResults();
        }
    };

    mountBaseLayout();
    renderSlotsSection();
    renderResults();

    container.addEventListener("click", handleInteraction);
    container.addEventListener("change", handleInteraction);

    const unsubscribe = globalStore.subscribe(() => {
        syncGenerationWithoutReset();
    });

    return () => {
        unsubscribe();
        container.removeEventListener("click", handleInteraction);
        container.removeEventListener("change", handleInteraction);
    };
}
