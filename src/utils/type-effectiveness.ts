import type { PokemonType } from "../data/constants.js";
import { getTypeMatchupsForGen } from "../data/constants.js";
import {
    ABILITY_EFFECT_DEFINITIONS,
    ATTACKER_EFFECT_DEFINITIONS,
    DEFENDER_EFFECT_DEFINITIONS,
    ITEM_EFFECT_DEFINITIONS,
} from "../data/type-effects.js";

const DEFAULT_GEN9_MATCHUPS = getTypeMatchupsForGen(9);

export interface TypeEffectReason {
    effect: string;
    labelKo: string;
    status: "applied" | "ignored";
    detail: string;
}

export interface TypeEffectivenessInput {
    attackType: PokemonType;
    defenderTypes: readonly PokemonType[];
    defenderAbility?: string | null;
    defenderItem?: string | null;
    teraType?: PokemonType | "stellar" | null;
    defenderEffects?: readonly string[];
    attackerEffects?: readonly string[];
    gen?: number | "champions";
    typeMatchups?: Record<PokemonType, Record<PokemonType, number>>;
}

export interface TypeEffectivenessResult {
    effectiveDefenderTypes: PokemonType[];
    baseMultiplier: number;
    finalMultiplier: number;
    reasons: TypeEffectReason[];
    teraNote?: string;
}

export interface TerastalStabResult {
    multiplier: number;
    supported: boolean;
    note?: string;
}

/**
 * 테라스탈 규칙을 포함한 자속 보정(STAB) 배율 계산
 * - 일반 테라스탈: 원래 타입 STAB(1.5) 유지, 테라 타입 일치 시 1.5, 둘 다 일치 시 2.0
 * - 스텔라 테라스탈: 1회성 부스트는 미지원으로 표기하고 원래 타입 기준만 반환
 */
export function calculateTerastalStab(
    moveType: PokemonType,
    originalTypes: readonly PokemonType[],
    teraType?: PokemonType | "stellar" | null,
): TerastalStabResult {
    const inOriginal = originalTypes.includes(moveType);

    if (teraType === "stellar") {
        return {
            multiplier: inOriginal ? 1.5 : 1.0,
            supported: false,
            note: "미지원 (스텔라 테라스탈 1회성 부스트 미지원)",
        };
    }

    if (teraType) {
        const matchesTera = teraType === moveType;
        if (inOriginal && matchesTera) {
            return { multiplier: 2.0, supported: true };
        }
        if (inOriginal || matchesTera) {
            return { multiplier: 1.5, supported: true };
        }
        return { multiplier: 1.0, supported: true };
    }

    return {
        multiplier: inOriginal ? 1.5 : 1.0,
        supported: true,
    };
}

/**
 * BattleState 없이 순수 값만으로 타입 상성 및 효과를 계산합니다.
 *
 * 적용 순서:
 * 1. 방어 타입 확정 (테라스탈 / soak, magic_powder / roost / forests_curse, trick_or_treat)
 * 2. 기본 상성 배율 및 타입 무효 해제 (겨냥표적, 접지, 꿰뚫어보기/냄새구별/미라클아이/배짱/심안) -> baseMultiplier
 * 3. 도구·특성 면역 판정 (풍선, 부유, 흡수/면역 특성, 불가사의부적)
 * 4. 배율 보정 특성 적용 (두꺼운지방/내열/수포/정화의소금/건조피부, 필터/하드록/프리즘아머) -> finalMultiplier
 */
export function calculateTypeEffectiveness(input: TypeEffectivenessInput): TypeEffectivenessResult {
    const {
        attackType,
        defenderTypes,
        defenderAbility = null,
        defenderItem = null,
        teraType = null,
        defenderEffects = [],
        attackerEffects = [],
        gen = 9,
        typeMatchups,
    } = input;

    const matchups = typeMatchups ?? (gen === 9 ? DEFAULT_GEN9_MATCHUPS : getTypeMatchupsForGen(gen));
    const reasons: TypeEffectReason[] = [];

    // 1. 방어 타입 확정
    let baseTypes: PokemonType[] = [...defenderTypes];
    let addedType: PokemonType | null = null;
    let teraNote: string | undefined;

    if (teraType === "stellar") {
        teraNote = "미지원 (스텔라 테라스탈 1회성 부스트 미지원)";
    }

    if (teraType && teraType !== "stellar") {
        baseTypes = [teraType];
        reasons.push({
            effect: "terastal",
            labelKo: "테라스탈",
            status: "applied",
            detail: `방어 타입이 ${teraType}(으)로 교체됨`,
        });
    }

    for (const effName of defenderEffects) {
        const def = DEFENDER_EFFECT_DEFINITIONS[effName];
        if (!def) continue;

        if (def.category === "type_change" || def.category === "type_add" || def.category === "type_remove") {
            if (teraType) {
                reasons.push({
                    effect: def.name,
                    labelKo: def.nameKo,
                    status: "ignored",
                    detail: "효과 무시됨 (테라스탈 상태)",
                });
                continue;
            }

            if (def.category === "type_change" && def.targetType) {
                baseTypes = [def.targetType];
                addedType = null;
                reasons.push({
                    effect: def.name,
                    labelKo: def.nameKo,
                    status: "applied",
                    detail: `고유 타입이 ${def.targetType}(으)로 변경됨`,
                });
            } else if (def.category === "type_remove" && def.targetType) {
                if (baseTypes.includes(def.targetType)) {
                    baseTypes = baseTypes.filter((t) => t !== def.targetType);
                    if (addedType === def.targetType) addedType = null;
                    reasons.push({
                        effect: def.name,
                        labelKo: def.nameKo,
                        status: "applied",
                        detail: `${def.targetType} 타입이 일시 제거됨`,
                    });
                } else {
                    reasons.push({
                        effect: def.name,
                        labelKo: def.nameKo,
                        status: "ignored",
                        detail: "효과 무시됨 (대상 타입 없음)",
                    });
                }
            } else if (def.category === "type_add" && def.targetType) {
                if (baseTypes.includes(def.targetType) || addedType === def.targetType) {
                    reasons.push({
                        effect: def.name,
                        labelKo: def.nameKo,
                        status: "ignored",
                        detail: "효과 무시됨 (이미 보유한 타입)",
                    });
                } else {
                    addedType = def.targetType;
                    reasons.push({
                        effect: def.name,
                        labelKo: def.nameKo,
                        status: "applied",
                        detail: `${def.targetType} 타입이 추가됨`,
                    });
                }
            }
        }
    }

    const effectiveDefenderTypes: PokemonType[] = addedType ? [...baseTypes, addedType] : [...baseTypes];

    // 2. 접지 및 타입 무효 해제 판정 -> baseMultiplier 계산
    const isGrounded =
        defenderEffects.includes("smack_down") || defenderEffects.includes("grounded") || defenderItem === "iron_ball";

    if (defenderEffects.includes("smack_down")) {
        const def = DEFENDER_EFFECT_DEFINITIONS.smack_down!;
        reasons.push({ effect: def.name, labelKo: def.nameKo, status: "applied", detail: "접지 상태 적용" });
    }
    if (defenderEffects.includes("grounded")) {
        const def = DEFENDER_EFFECT_DEFINITIONS.grounded!;
        reasons.push({ effect: def.name, labelKo: def.nameKo, status: "applied", detail: "접지 상태 적용" });
    }
    if (defenderItem === "iron_ball") {
        const def = ITEM_EFFECT_DEFINITIONS.iron_ball!;
        reasons.push({ effect: def.name, labelKo: def.nameKo, status: "applied", detail: "접지 상태 적용" });
    }

    const hasRingTarget = defenderItem === "ring_target";
    if (hasRingTarget) {
        const def = ITEM_EFFECT_DEFINITIONS.ring_target!;
        reasons.push({
            effect: def.name,
            labelKo: def.nameKo,
            status: "applied",
            detail: "타입 상성 무효(0배)를 1배로 취급",
        });
    }

    const activeNegateRules: Array<{ attackType: PokemonType; defenderType: PokemonType }> = [];
    for (const effName of defenderEffects) {
        const def = DEFENDER_EFFECT_DEFINITIONS[effName];
        if (def?.category === "negate_type_immunity" && def.negatesImmunity) {
            activeNegateRules.push(...def.negatesImmunity);
            reasons.push({
                effect: def.name,
                labelKo: def.nameKo,
                status: "applied",
                detail: "상성 무효 해제 적용",
            });
        }
    }
    for (const effName of attackerEffects) {
        const def = ATTACKER_EFFECT_DEFINITIONS[effName];
        if (def?.category === "negate_type_immunity" && def.negatesImmunity) {
            activeNegateRules.push(...def.negatesImmunity);
            reasons.push({
                effect: def.name,
                labelKo: def.nameKo,
                status: "applied",
                detail: "공격자 무효 해제 적용",
            });
        }
    }

    let baseMultiplier = 1.0;
    for (const defType of effectiveDefenderTypes) {
        let typeMult = matchups[attackType]?.[defType] ?? 1.0;

        if (typeMult === 0) {
            const negatedByGround = isGrounded && attackType === "ground" && defType === "flying";
            const negatedByRule = activeNegateRules.some(
                (r) => r.attackType === attackType && r.defenderType === defType,
            );
            if (hasRingTarget || negatedByGround || negatedByRule) {
                typeMult = 1.0;
            }
        }

        baseMultiplier *= typeMult;
    }

    // 3. 도구·특성 면역 판정 (불가사의부적 포함)
    let finalMultiplier = baseMultiplier;
    let isImmuneByEffect = false;

    if (defenderItem === "air_balloon") {
        const itemDef = ITEM_EFFECT_DEFINITIONS.air_balloon!;
        if (attackType === "ground") {
            if (isGrounded) {
                reasons.push({
                    effect: itemDef.name,
                    labelKo: itemDef.nameKo,
                    status: "ignored",
                    detail: "접지 상태로 인해 땅 면역 무시됨",
                });
            } else {
                finalMultiplier = 0;
                isImmuneByEffect = true;
                reasons.push({
                    effect: itemDef.name,
                    labelKo: itemDef.nameKo,
                    status: "applied",
                    detail: "땅 타입 공격 무효 (0배)",
                });
            }
        }
    }

    const abilityDef = defenderAbility ? ABILITY_EFFECT_DEFINITIONS[defenderAbility] : undefined;
    if (!isImmuneByEffect && abilityDef) {
        if (abilityDef.name === "levitate") {
            if (attackType === "ground") {
                if (isGrounded) {
                    reasons.push({
                        effect: abilityDef.name,
                        labelKo: abilityDef.nameKo,
                        status: "ignored",
                        detail: "접지 상태로 인해 땅 면역 무시됨",
                    });
                } else {
                    finalMultiplier = 0;
                    isImmuneByEffect = true;
                    reasons.push({
                        effect: abilityDef.name,
                        labelKo: abilityDef.nameKo,
                        status: "applied",
                        detail: "땅 타입 공격 무효 (0배)",
                    });
                }
            }
        } else if (abilityDef.immuneToTypes?.includes(attackType)) {
            finalMultiplier = 0;
            isImmuneByEffect = true;
            reasons.push({
                effect: abilityDef.name,
                labelKo: abilityDef.nameKo,
                status: "applied",
                detail: `${attackType} 타입 공격 무효 (0배)`,
            });
        } else if (abilityDef.requiresSuperEffective) {
            if (baseMultiplier <= 1) {
                finalMultiplier = 0;
                isImmuneByEffect = true;
                reasons.push({
                    effect: abilityDef.name,
                    labelKo: abilityDef.nameKo,
                    status: "applied",
                    detail: "효과가 굉장한 공격이 아니므로 무효 (0배)",
                });
            }
        }
    }

    // 4. 배율 보정 특성 적용 (면역이 아닐 때)
    if (!isImmuneByEffect && abilityDef && abilityDef.multiplier !== undefined) {
        const matchesAttackType =
            !abilityDef.modifierAttackTypes || abilityDef.modifierAttackTypes.includes(attackType);
        const matchesSuperEffective = !abilityDef.onlyOnSuperEffective || baseMultiplier > 1;

        if (matchesAttackType && matchesSuperEffective) {
            finalMultiplier *= abilityDef.multiplier;
            reasons.push({
                effect: abilityDef.name,
                labelKo: abilityDef.nameKo,
                status: "applied",
                detail: `배율 ×${abilityDef.multiplier} 적용`,
            });
        }
    }

    return {
        effectiveDefenderTypes,
        baseMultiplier,
        finalMultiplier,
        reasons,
        ...(teraNote ? { teraNote } : {}),
    };
}
