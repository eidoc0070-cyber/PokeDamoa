import type {
    BattlePokemon,
    BattleState,
    ConditionNode,
    EffectAction,
    EffectTag,
    EventHook,
    TargetType,
} from "./types.js";

const VALID_HOOKS = new Set<EventHook>([
    "onEntry",
    "onBeforeMove",
    "onMoveValidate",
    "onTypeCalc",
    "onDamageCalc",
    "onBeforeDamage",
    "onAfterDamage",
    "onAfterMove",
    "onTurnStart",
    "onTurnEnd",
    "onFaint",
    "onSwitchOut",
    "onStatCalc",
    "onWeatherModify",
    "onFieldModify",
]);

const VALID_ACTIONS = new Set<EffectAction>([
    "modify_rank",
    "modify_stat",
    "modify_damage",
    "modify_type_matchup",
    "nullify_move",
    "survive_lethal",
    "restrict_move",
    "ignore_ability",
    "apply_status",
    "cure_status",
    "apply_volatile",
    "cure_volatile",
    "heal",
    "damage",
    "drain",
    "recoil",
    "set_weather",
    "set_field",
    "set_hazard",
    "clear_hazard",
    "set_screen",
    "prevent_action",
    "custom",
]);

const VALID_TARGETS = new Set<TargetType>(["self", "opponent", "ally", "field", "side", "opponent_side", "all"]);

export interface ValidationResult {
    valid: boolean;
    errors: string[];
}

/**
 * JSON으로 정의된 EffectTag의 스키마 유효성을 검증합니다.
 */
export function validateEffectTag(tag: unknown): ValidationResult {
    const errors: string[] = [];
    if (!tag || typeof tag !== "object") {
        return { valid: false, errors: ["EffectTag must be a non-null object"] };
    }

    const t = tag as Record<string, unknown>;
    if (typeof t.id !== "string" || t.id.trim() === "") {
        errors.push("Missing or invalid 'id' (non-empty string required)");
    }
    if (typeof t.trigger !== "string" || !VALID_HOOKS.has(t.trigger as EventHook)) {
        errors.push(`Invalid 'trigger': ${String(t.trigger)}`);
    }
    if (typeof t.action !== "string" || !VALID_ACTIONS.has(t.action as EffectAction)) {
        errors.push(`Invalid 'action': ${String(t.action)}`);
    }
    if (typeof t.target !== "string" || !VALID_TARGETS.has(t.target as TargetType)) {
        errors.push(`Invalid 'target': ${String(t.target)}`);
    }
    if (t.params !== undefined && (typeof t.params !== "object" || t.params === null)) {
        errors.push("'params' must be an object");
    }

    return { valid: errors.length === 0, errors };
}

/**
 * 잘못된 EffectTag를 걸러내고 유효한 태그만 반환합니다.
 * 잘못된 데이터가 배틀 전체를 중단시키지 않도록 경고만 남기고 무시합니다.
 */
export function sanitizeEffectTags(tags: unknown[]): EffectTag[] {
    if (!Array.isArray(tags)) return [];
    const valid: EffectTag[] = [];
    for (const raw of tags) {
        const res = validateEffectTag(raw);
        if (res.valid) {
            valid.push(raw as EffectTag);
        } else {
            console.warn(`[BattleEngine] Invalid EffectTag ignored:`, res.errors, raw);
        }
    }
    return valid;
}

function getPropertyValue(
    state: BattleState,
    pokemon: BattlePokemon,
    opponent: BattlePokemon | undefined,
    prop: string,
    context: Record<string, any>,
): any {
    switch (prop) {
        case "hp_percent":
            return pokemon.maxHp > 0 ? (pokemon.currentHp / pokemon.maxHp) * 100 : 0;
        case "hp":
            return pokemon.currentHp;
        case "max_hp":
            return pokemon.maxHp;
        case "opponent_hp_percent":
            return opponent && opponent.maxHp > 0 ? (opponent.currentHp / opponent.maxHp) * 100 : 0;
        case "opponent_hp":
            return opponent?.currentHp ?? 0;
        case "types":
            return pokemon.data.types;
        case "opponent_types":
            return opponent?.data.types ?? [];
        case "ability_id":
            return pokemon.abilityId ?? null;
        case "item_id":
            return pokemon.itemId ?? null;
        case "opponent_ability_id":
            return opponent?.abilityId ?? null;
        case "opponent_item_id":
            return opponent?.itemId ?? null;
        case "status":
            return pokemon.status || "none";
        case "opponent_status":
            return opponent?.status || "none";
        case "volatile":
            return Object.keys(pokemon.volatileStatuses || {});
        case "move_type":
            return context.move?.type;
        case "move_category":
            return context.move?.category;
        case "move_power":
            return context.move?.power ?? 0;
        case "move_id":
            return context.move?.id ?? null;
        case "move_flags":
            return context.move?.flags ?? [];
        case "is_contact":
            return Boolean(context.move?.flags?.includes("contact") || context.move?.isContact);
        case "weather":
            return state.weatherState?.id || state.weather || "none";
        case "field":
            return state.fieldState?.id || state.field || "none";
        case "is_crit":
            return Boolean(context.isCrit);
        case "damage_dealt":
            return context.damageDealt ?? 0;
        case "lethal_damage":
            return typeof context.incomingDamage === "number" && context.incomingDamage >= pokemon.currentHp;
        case "random":
            return Math.random() * 100;
        default:
            return context[prop];
    }
}

function compareValues(actual: any, op: string, expected: any): boolean {
    switch (op) {
        case "==":
            return actual === expected;
        case "!=":
            return actual !== expected;
        case ">":
            return Number(actual) > Number(expected);
        case ">=":
            return Number(actual) >= Number(expected);
        case "<":
            return Number(actual) < Number(expected);
        case "<=":
            return Number(actual) <= Number(expected);
        case "in":
            return Array.isArray(expected) ? expected.includes(actual) : false;
        case "not_in":
            return Array.isArray(expected) ? !expected.includes(actual) : true;
        case "has":
            return Array.isArray(actual) ? actual.includes(expected) : false;
        default:
            return false;
    }
}

/**
 * 단일 문자열, AND/OR/NOT 중첩 조건, 구조화된 조건 객체를 모두 평가합니다.
 */
export function evaluateCondition(
    state: BattleState,
    pokemon: BattlePokemon,
    opponent: BattlePokemon | undefined,
    condition: ConditionNode | undefined,
    context: Record<string, any> = {},
): boolean {
    if (!condition) return true;

    try {
        if (typeof condition === "string") {
            const parts = condition.trim().split(/\s+/);
            if (parts.length < 3) return false;
            const [prop, op, ...rest] = parts;
            const valStr = rest.join(" ");
            const numVal = Number(valStr);
            const expected =
                valStr === "true" ? true : valStr === "false" ? false : Number.isNaN(numVal) ? valStr : numVal;
            const actual = getPropertyValue(state, pokemon, opponent, prop || "", context);
            if (actual === undefined) return false;
            return compareValues(actual, op || "", expected);
        }

        if ("and" in condition) {
            return condition.and.every((sub) => evaluateCondition(state, pokemon, opponent, sub, context));
        }
        if ("or" in condition) {
            return condition.or.some((sub) => evaluateCondition(state, pokemon, opponent, sub, context));
        }
        if ("not" in condition) {
            return !evaluateCondition(state, pokemon, opponent, condition.not, context);
        }
        if ("prop" in condition) {
            const actual = getPropertyValue(state, pokemon, opponent, condition.prop, context);
            if (actual === undefined) return false;
            return compareValues(actual, condition.op, condition.value);
        }

        return false;
    } catch (err) {
        console.error("[BattleEngine] Condition evaluation error:", err);
        return false;
    }
}
