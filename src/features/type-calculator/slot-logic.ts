import type { PokemonType } from "../../data/constants.js";
import { getTypeMatchupsForGen, getTypesForGenList, normalizeGeneration } from "../../data/constants.js";
import { DEFENDER_EFFECT_DEFINITIONS } from "../../data/type-effects.js";
import type { TerastalStabResult, TypeEffectReason } from "../../utils/type-effectiveness.js";
import { calculateTerastalStab, calculateTypeEffectiveness } from "../../utils/type-effectiveness.js";

export type TypeSlotInputMode = "manual";

export interface TypeAnalysisSlot {
    id: string;
    inputMode: TypeSlotInputMode;
    /** 방어자 고유 타입 (기본 최대 2개, 3~4개 선택 시 가상 조합) */
    defenseTypes: (PokemonType | "none")[];
    /** 공격 기술 타입 (최대 4개, 고유 타입과 별도 관리) */
    moveTypes: (PokemonType | "none")[];
    teraType: PokemonType | "stellar" | null;
    defenderAbility: string | null;
    defenderItem: string | null;
    defenderEffects: string[];
    attackerEffects: string[];
    /** 세부 효과 패널 펼침 여부 (기본 접힘 false) */
    isExpanded: boolean;
}

export interface GenAvailability {
    normalizedGen: number;
    isAbilitySupported: boolean;
    isTerastalSupported: boolean;
}

export interface DefenseMultiplierGroup {
    multiplier: number;
    label: string;
    attackTypes: PokemonType[];
}

export interface ChangedMatchupItem {
    attackType: PokemonType;
    before: number;
    after: number;
}

export interface SlotDefenseAnalysis {
    activeDefenseTypes: PokemonType[];
    effectiveDefenderTypes: PokemonType[];
    isVirtualCombo: boolean;
    groups: DefenseMultiplierGroup[];
    /** 효과 적용 전/후 비교 정보 */
    hasEffectChanges: boolean;
    reasons: TypeEffectReason[];
    changedMatchups: ChangedMatchupItem[];
    /** 효과 미적용 순수 기본 상성 배율 맵 (비교용) */
    rawMatchups: Record<PokemonType, number>;
    /** 효과 적용 후 최종 배율 맵 */
    finalMatchups: Record<PokemonType, number>;
}

export interface OffenseStabBadge {
    moveType: PokemonType;
    stab: TerastalStabResult;
}

export interface SlotOffenseAnalysis {
    activeMoveTypes: PokemonType[];
    superEffective: PokemonType[]; // >= 2
    neutral: PokemonType[]; // === 1
    resisted: PokemonType[]; // > 0 && < 1
    immune: PokemonType[]; // === 0
    stabBadges: OffenseStabBadge[];
}

const TYPE_CHANGE_EFFECTS = new Set(["soak", "magic_powder", "forests_curse", "trick_or_treat", "roost"]);
const OFFENSE_IMMUNITY_NEGATE_EFFECTS = new Set(["foresight", "odor_sleuth", "miracle_eye"]);

export function createDefaultSlot(id = "slot-1"): TypeAnalysisSlot {
    return {
        id,
        inputMode: "manual",
        defenseTypes: ["none", "none", "none", "none"],
        moveTypes: ["none", "none", "none", "none"],
        teraType: null,
        defenderAbility: null,
        defenderItem: null,
        defenderEffects: [],
        attackerEffects: [],
        isExpanded: false,
    };
}

/**
 * 세대별 특성·테라스탈 가용성을 반환합니다.
 * - 특성: 3세대 이상
 * - 테라스탈: 9세대 및 champions (Showdown mods/champions/scripts.ts gen: 9, canTerastallize 유지 확인)
 */
export function getGenAvailability(gen: number | "champions"): GenAvailability {
    const normalizedGen = normalizeGeneration(gen);
    return {
        normalizedGen,
        isAbilitySupported: normalizedGen >= 3,
        isTerastalSupported: normalizedGen >= 9,
    };
}

export function getActiveTypes(
    types: readonly (PokemonType | "none")[],
    availableTypes: readonly PokemonType[],
): PokemonType[] {
    const filtered = types.filter((t): t is PokemonType => t !== "none" && availableTypes.includes(t));
    return Array.from(new Set(filtered));
}

export function isVirtualComboSlot(slot: TypeAnalysisSlot, availableTypes: readonly PokemonType[]): boolean {
    return getActiveTypes(slot.defenseTypes, availableTypes).length >= 3;
}

/**
 * 배율 숫자에 대한 표시 라벨 생성
 * - 0 -> "무효 (0배)"
 * - 그 외(4, 3, 2, 1.5, 1.25, 0.5, 0.375, 0.25 등) -> "${m}배"
 */
export function formatMultiplierLabel(multiplier: number): string {
    if (multiplier === 0) return "무효 (0배)";
    return `${multiplier}배`;
}

/**
 * 슬롯의 방어 상성을 순수 함수로 계산합니다.
 * 방어자 특성·도구·테라스탈·방어자 효과는 방어 상성에만 적용됩니다.
 */
export function analyzeSlotDefense(slot: TypeAnalysisSlot, gen: number | "champions"): SlotDefenseAnalysis | null {
    const availableTypes = getTypesForGenList(gen);
    const activeDefenseTypes = getActiveTypes(slot.defenseTypes, availableTypes);
    if (activeDefenseTypes.length === 0) return null;

    const genMatchups = getTypeMatchupsForGen(gen);
    const { isAbilitySupported, isTerastalSupported } = getGenAvailability(gen);
    const isVirtualCombo = activeDefenseTypes.length >= 3;

    // 가상 조합(3개 이상)에서는 테라스탈 및 타입 변경·추가 효과를 비활성화
    const effectiveTeraType = isTerastalSupported && !isVirtualCombo ? slot.teraType : null;
    const effectiveAbility = isAbilitySupported ? slot.defenderAbility : null;
    const effectiveDefenderEffects = isVirtualCombo
        ? slot.defenderEffects.filter((e) => !TYPE_CHANGE_EFFECTS.has(e))
        : slot.defenderEffects;

    const rawMatchups = {} as Record<PokemonType, number>;
    const finalMatchups = {} as Record<PokemonType, number>;
    const bucketMap = new Map<number, PokemonType[]>();
    const changedMatchups: ChangedMatchupItem[] = [];
    const reasonMap = new Map<string, TypeEffectReason>();
    let effectiveDefenderTypes = [...activeDefenseTypes];

    for (const atkType of availableTypes) {
        const rawRes = calculateTypeEffectiveness({
            attackType: atkType,
            defenderTypes: activeDefenseTypes,
            gen,
            typeMatchups: genMatchups,
        });
        rawMatchups[atkType] = rawRes.finalMultiplier;

        const effRes = calculateTypeEffectiveness({
            attackType: atkType,
            defenderTypes: activeDefenseTypes,
            defenderAbility: effectiveAbility,
            defenderItem: slot.defenderItem,
            teraType: effectiveTeraType,
            defenderEffects: effectiveDefenderEffects,
            attackerEffects: slot.attackerEffects,
            gen,
            typeMatchups: genMatchups,
        });

        effectiveDefenderTypes = effRes.effectiveDefenderTypes;
        finalMatchups[atkType] = effRes.finalMultiplier;

        for (const r of effRes.reasons) {
            if (!reasonMap.has(`${r.effect}:${r.status}`)) {
                reasonMap.set(`${r.effect}:${r.status}`, r);
            }
        }

        if (rawRes.finalMultiplier !== effRes.finalMultiplier) {
            changedMatchups.push({
                attackType: atkType,
                before: rawRes.finalMultiplier,
                after: effRes.finalMultiplier,
            });
        }

        if (effRes.finalMultiplier !== 1) {
            const list = bucketMap.get(effRes.finalMultiplier) ?? [];
            list.push(atkType);
            bucketMap.set(effRes.finalMultiplier, list);
        }
    }

    const groups: DefenseMultiplierGroup[] = Array.from(bucketMap.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([multiplier, attackTypes]) => ({
            multiplier,
            label: formatMultiplierLabel(multiplier),
            attackTypes,
        }));

    const reasons = Array.from(reasonMap.values());
    const hasEffectChanges =
        changedMatchups.length > 0 ||
        reasons.length > 0 ||
        effectiveDefenderTypes.join(",") !== activeDefenseTypes.join(",");

    return {
        activeDefenseTypes,
        effectiveDefenderTypes,
        isVirtualCombo,
        groups,
        hasEffectChanges,
        reasons,
        changedMatchups,
        rawMatchups,
        finalMatchups,
    };
}

/**
 * 슬롯의 공격 범위를 순수 함수로 계산합니다.
 * 주의: 방어자 특성·도구는 방어 상성에만 적용하며, 공격 범위에는 attackerEffects(배짱·심안 등)와
 * 상성 무효 해제 효과(꿰뚫어보기·냄새구별·미라클아이)만 반영합니다.
 */
export function analyzeSlotOffense(slot: TypeAnalysisSlot, gen: number | "champions"): SlotOffenseAnalysis | null {
    const availableTypes = getTypesForGenList(gen);
    const activeMoveTypes = getActiveTypes(slot.moveTypes, availableTypes);
    if (activeMoveTypes.length === 0) return null;

    const genMatchups = getTypeMatchupsForGen(gen);
    const activeDefenseTypes = getActiveTypes(slot.defenseTypes, availableTypes);
    const { isTerastalSupported } = getGenAvailability(gen);
    const isVirtualCombo = activeDefenseTypes.length >= 3;
    const effectiveTeraType = isTerastalSupported && !isVirtualCombo ? slot.teraType : null;

    const offenseNegateEffects = slot.defenderEffects.filter((e) => OFFENSE_IMMUNITY_NEGATE_EFFECTS.has(e));

    const superEffective: PokemonType[] = [];
    const neutral: PokemonType[] = [];
    const resisted: PokemonType[] = [];
    const immune: PokemonType[] = [];

    for (const defType of availableTypes) {
        let maxMult = 0;
        for (const moveType of activeMoveTypes) {
            const res = calculateTypeEffectiveness({
                attackType: moveType,
                defenderTypes: [defType],
                // 공격 범위 계산에서는 방어자 특성/도구를 적용하지 않음
                defenderEffects: offenseNegateEffects,
                attackerEffects: slot.attackerEffects,
                gen,
                typeMatchups: genMatchups,
            });
            if (res.finalMultiplier > maxMult) {
                maxMult = res.finalMultiplier;
            }
        }

        if (maxMult >= 2) superEffective.push(defType);
        else if (maxMult === 1) neutral.push(defType);
        else if (maxMult > 0) resisted.push(defType);
        else immune.push(defType);
    }

    const stabBadges: OffenseStabBadge[] = activeMoveTypes.map((moveType) => ({
        moveType,
        stab: calculateTerastalStab(moveType, activeDefenseTypes, effectiveTeraType),
    }));

    return {
        activeMoveTypes,
        superEffective,
        neutral,
        resisted,
        immune,
        stabBadges,
    };
}

/**
 * 타입 변경·추가 효과 목록인지 판별
 */
export function isTypeChangeEffect(effectName: string): boolean {
    const def = DEFENDER_EFFECT_DEFINITIONS[effectName];
    return def ? TYPE_CHANGE_EFFECTS.has(def.name) : false;
}
