import type { PokemonType } from "./constants.js";

/**
 * 타입 효과 분류
 * - type_change: 방어자 고유 타입 변경
 * - type_add: 방어자 추가 타입 부여
 * - type_remove: 방어자 특정 타입 임시 제거
 * - grounding: 접지 상태 부여 (비행/부유/풍선 땅 면역 해제)
 * - negate_type_immunity: 타입 상성 무효(0배) 해제
 * - ability_immunity: 특정 타입 공격 0배
 * - ability_multiplier: 특정 조건에서 배율 보정
 * - item_immunity: 도구에 의한 면역 부여
 *
 * [2차 구현 후보 (이번 범위 제외)]
 * - freeze_dry (프리즈드라이): 물 타입에 대해 2배로 계산하는 공격 기술
 * - thousand_arrows (사우전드애로우): 비행 타입에 땅 공격이 1배로 적중하고 접지시키는 공격 기술
 */
export type TypeEffectCategory =
    | "type_change"
    | "type_add"
    | "type_remove"
    | "grounding"
    | "negate_type_immunity"
    | "ability_immunity"
    | "ability_multiplier"
    | "item_immunity";

export interface TypeEffectDefinition {
    /** 효과 식별 이름 (데이터 테이블 키와 동일) */
    name: string;
    /** 한국어 이름 */
    nameKo: string;
    /** 분류 */
    category: TypeEffectCategory;
    /** 기준 세대 (9세대 규칙 기준) */
    gen: number;
    /** abilities-data.json의 실제 특성 ID (특성인 경우) */
    abilityId?: number;
    /** 변경/추가/제거할 타입 */
    targetType?: PokemonType;
    /** 면역 해제 대상 (공격 타입 -> 방어 타입) */
    negatesImmunity?: Array<{ attackType: PokemonType; defenderType: PokemonType }>;
    /** 전 타입 상성 무효 해제 여부 (겨냥표적) */
    negatesAllTypeImmunities?: boolean;
    /** 면역 부여 공격 타입 목록 */
    immuneToTypes?: PokemonType[];
    /** 불가사의부적 여부 (2배 이상만 적중) */
    requiresSuperEffective?: boolean;
    /** 배율 보정 대상 공격 타입 목록 (미지정 시 조건부 전체) */
    modifierAttackTypes?: PokemonType[];
    /** 배율 보정 값 (예: 0.5, 0.75, 1.25) */
    multiplier?: number;
    /** 효과가 굉장함(>1배)일 때만 배율 보정 적용 여부 */
    onlyOnSuperEffective?: boolean;
}

export const DEFENDER_EFFECT_DEFINITIONS: Record<string, TypeEffectDefinition> = {
    soak: {
        name: "soak",
        nameKo: "물붓기",
        category: "type_change",
        gen: 9,
        targetType: "water",
    },
    magic_powder: {
        name: "magic_powder",
        nameKo: "마법가루",
        category: "type_change",
        gen: 9,
        targetType: "psychic",
    },
    forests_curse: {
        name: "forests_curse",
        nameKo: "숲의저주",
        category: "type_add",
        gen: 9,
        targetType: "grass",
    },
    trick_or_treat: {
        name: "trick_or_treat",
        nameKo: "핼러윈",
        category: "type_add",
        gen: 9,
        targetType: "ghost",
    },
    roost: {
        name: "roost",
        nameKo: "날개쉬기",
        category: "type_remove",
        gen: 9,
        targetType: "flying",
    },
    smack_down: {
        name: "smack_down",
        nameKo: "떨어뜨리기",
        category: "grounding",
        gen: 9,
    },
    // 중력(gravity)과 뿌리박기(ingrain)는 Showdown isGrounded()에서 동일하게 접지(true)를 반환하므로 통합
    grounded: {
        name: "grounded",
        nameKo: "접지 상태 (중력·뿌리박기)",
        category: "grounding",
        gen: 9,
    },
    foresight: {
        name: "foresight",
        nameKo: "꿰뚫어보기",
        category: "negate_type_immunity",
        gen: 9,
        negatesImmunity: [
            { attackType: "normal", defenderType: "ghost" },
            { attackType: "fighting", defenderType: "ghost" },
        ],
    },
    odor_sleuth: {
        name: "odor_sleuth",
        nameKo: "냄새구별",
        category: "negate_type_immunity",
        gen: 9,
        negatesImmunity: [
            { attackType: "normal", defenderType: "ghost" },
            { attackType: "fighting", defenderType: "ghost" },
        ],
    },
    miracle_eye: {
        name: "miracle_eye",
        nameKo: "미라클아이",
        category: "negate_type_immunity",
        gen: 9,
        negatesImmunity: [{ attackType: "psychic", defenderType: "dark" }],
    },
};

export const ATTACKER_EFFECT_DEFINITIONS: Record<string, TypeEffectDefinition> = {
    scrappy: {
        name: "scrappy",
        nameKo: "배짱",
        category: "negate_type_immunity",
        gen: 9,
        abilityId: 113,
        negatesImmunity: [
            { attackType: "normal", defenderType: "ghost" },
            { attackType: "fighting", defenderType: "ghost" },
        ],
    },
    minds_eye: {
        name: "minds_eye",
        nameKo: "심안",
        category: "negate_type_immunity",
        gen: 9,
        abilityId: 299,
        negatesImmunity: [
            { attackType: "normal", defenderType: "ghost" },
            { attackType: "fighting", defenderType: "ghost" },
        ],
    },
};

export const ABILITY_EFFECT_DEFINITIONS: Record<string, TypeEffectDefinition> = {
    levitate: {
        name: "levitate",
        nameKo: "부유",
        category: "ability_immunity",
        gen: 9,
        abilityId: 26,
        immuneToTypes: ["ground"],
    },
    earth_eater: {
        name: "earth_eater",
        nameKo: "흙먹기",
        category: "ability_immunity",
        gen: 9,
        abilityId: 297,
        immuneToTypes: ["ground"],
    },
    water_absorb: {
        name: "water_absorb",
        nameKo: "저수",
        category: "ability_immunity",
        gen: 9,
        abilityId: 11,
        immuneToTypes: ["water"],
    },
    dry_skin: {
        name: "dry_skin",
        nameKo: "건조피부",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 87,
        immuneToTypes: ["water"],
        modifierAttackTypes: ["fire"],
        multiplier: 1.25,
    },
    storm_drain: {
        name: "storm_drain",
        nameKo: "마중물",
        category: "ability_immunity",
        gen: 9,
        abilityId: 114,
        immuneToTypes: ["water"],
    },
    volt_absorb: {
        name: "volt_absorb",
        nameKo: "축전",
        category: "ability_immunity",
        gen: 9,
        abilityId: 10,
        immuneToTypes: ["electric"],
    },
    motor_drive: {
        name: "motor_drive",
        nameKo: "전기엔진",
        category: "ability_immunity",
        gen: 9,
        abilityId: 78,
        immuneToTypes: ["electric"],
    },
    lightning_rod: {
        name: "lightning_rod",
        nameKo: "피뢰침",
        category: "ability_immunity",
        gen: 9,
        abilityId: 31,
        immuneToTypes: ["electric"],
    },
    flash_fire: {
        name: "flash_fire",
        nameKo: "타오르는불꽃",
        category: "ability_immunity",
        gen: 9,
        abilityId: 18,
        immuneToTypes: ["fire"],
    },
    well_baked_body: {
        name: "well_baked_body",
        nameKo: "노릇노릇바디",
        category: "ability_immunity",
        gen: 9,
        abilityId: 273,
        immuneToTypes: ["fire"],
    },
    sap_sipper: {
        name: "sap_sipper",
        nameKo: "초식",
        category: "ability_immunity",
        gen: 9,
        abilityId: 157,
        immuneToTypes: ["grass"],
    },
    wonder_guard: {
        name: "wonder_guard",
        nameKo: "불가사의부적",
        category: "ability_immunity",
        gen: 9,
        abilityId: 25,
        requiresSuperEffective: true,
    },
    thick_fat: {
        name: "thick_fat",
        nameKo: "두꺼운지방",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 47,
        modifierAttackTypes: ["fire", "ice"],
        multiplier: 0.5,
    },
    heatproof: {
        name: "heatproof",
        nameKo: "내열",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 85,
        modifierAttackTypes: ["fire"],
        multiplier: 0.5,
    },
    water_bubble: {
        name: "water_bubble",
        nameKo: "수포",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 199,
        modifierAttackTypes: ["fire"],
        multiplier: 0.5,
    },
    purifying_salt: {
        name: "purifying_salt",
        nameKo: "정화의소금",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 272,
        modifierAttackTypes: ["ghost"],
        multiplier: 0.5,
    },
    filter: {
        name: "filter",
        nameKo: "필터",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 111,
        multiplier: 0.75,
        onlyOnSuperEffective: true,
    },
    solid_rock: {
        name: "solid_rock",
        nameKo: "하드록",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 116,
        multiplier: 0.75,
        onlyOnSuperEffective: true,
    },
    prism_armor: {
        name: "prism_armor",
        nameKo: "프리즘아머",
        category: "ability_multiplier",
        gen: 9,
        abilityId: 232,
        multiplier: 0.75,
        onlyOnSuperEffective: true,
    },
};

export const ITEM_EFFECT_DEFINITIONS: Record<string, TypeEffectDefinition> = {
    iron_ball: {
        name: "iron_ball",
        nameKo: "검은쇠구슬",
        category: "grounding",
        gen: 9,
    },
    air_balloon: {
        name: "air_balloon",
        nameKo: "풍선",
        category: "item_immunity",
        gen: 9,
        immuneToTypes: ["ground"],
    },
    ring_target: {
        name: "ring_target",
        nameKo: "겨냥표적",
        category: "negate_type_immunity",
        gen: 9,
        negatesAllTypeImmunities: true,
    },
};
