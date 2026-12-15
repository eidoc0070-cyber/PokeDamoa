import { getTypeMatchupsForGen } from "../../data/constants.js";
import type { MoveData, PokemonData } from "../../data/pokeapi.js";
import type { PokemonSlot } from "../party-builder/types.js";

// 샌드백 AI 기본 세대 (세대별 정확도 개선은 추후 작업)
export const BATTLE_AI_GENERATION = 9 as const;
// 호출 시마다 딥카피를 피하기 위해 모듈 수준에서 한 번만 상성 테이블 생성
export const BATTLE_AI_TYPE_MATCHUPS = getTypeMatchupsForGen(BATTLE_AI_GENERATION);

export type AILevel = "beginner" | "normal" | "expert";

export type EventHook =
    | "onEntry"
    | "onBeforeMove"
    | "onMoveValidate"
    | "onTypeCalc"
    | "onDamageCalc"
    | "onBeforeDamage"
    | "onAfterDamage"
    | "onAfterMove"
    | "onTurnStart"
    | "onTurnEnd"
    | "onFaint"
    | "onSwitchOut"
    | "onStatCalc"
    | "onWeatherModify"
    | "onFieldModify";

export type TargetType = "self" | "opponent" | "ally" | "field" | "side" | "opponent_side" | "all";

export type EffectAction =
    | "modify_rank"
    | "modify_stat"
    | "modify_damage"
    | "modify_type_matchup"
    | "nullify_move"
    | "survive_lethal"
    | "restrict_move"
    | "ignore_ability"
    | "apply_status"
    | "cure_status"
    | "apply_volatile"
    | "cure_volatile"
    | "heal"
    | "damage"
    | "drain"
    | "recoil"
    | "set_weather"
    | "set_field"
    | "set_hazard"
    | "clear_hazard"
    | "set_screen"
    | "prevent_action"
    | "custom";

export type ConditionOperator = "==" | "!=" | ">" | ">=" | "<" | "<=" | "in" | "not_in" | "has";

export type ConditionNode =
    | string
    | {
          and: ConditionNode[];
      }
    | {
          or: ConditionNode[];
      }
    | {
          not: ConditionNode;
      }
    | {
          prop: string;
          op: ConditionOperator;
          value: any;
      };

export type StackPolicy = "stack" | "replace" | "ignore" | "refresh";

export interface EffectTag {
    id: string;
    trigger: EventHook;
    condition?: ConditionNode;
    action: EffectAction;
    params: Record<string, any>;
    target: TargetType;
    priority: number;
    sourceType: "ability" | "item" | "move" | "system" | "weather" | "field" | "hazard" | "screen";
    duration?: number;
    stackPolicy?: StackPolicy;
    maxUses?: number;
    oncePerTurn?: boolean;
    endCondition?: ConditionNode;
}

export interface BattleStats {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
}

export interface StatusInstance {
    id: string;
    turnsRemaining?: number;
    counter?: number;
    lockedMoveId?: number;
    data?: Record<string, any>;
}

export interface EffectUsageRecord {
    totalUses: number;
    turnUses: number;
    lastTurnUsed?: number;
}

export interface HazardState {
    id: string;
    layers: number;
    maxLayers?: number;
    effectTags?: EffectTag[];
}

export interface ScreenState {
    id: string;
    turnsRemaining: number;
    effectTags?: EffectTag[];
}

export interface TimedFieldEffect {
    id: string;
    turnsRemaining: number;
    effectTags?: EffectTag[];
}

export interface BattlePokemon extends PokemonSlot {
    data: PokemonData;
    currentHp: number;
    maxHp: number;
    calculatedStats: BattleStats;
    ranks: {
        atk: number;
        def: number;
        spa: number;
        spd: number;
        spe: number;
        accuracy: number;
        evasion: number;
    };
    moves: MoveData[];
    status?: string | null;
    statusState?: StatusInstance | null;
    volatileStatuses?: Record<string, StatusInstance>;
    isFainted: boolean;
    abilityId?: number | null;
    itemId?: number | null;
    effectTags: EffectTag[]; // 활성화된 모든 효과 (특성, 도구, 기술 효과 등)
    effectUsage?: Record<string, EffectUsageRecord>;
    lastMoveId?: number | null;
}

export interface BattleSide {
    name: string;
    team: BattlePokemon[];
    activeIdx: number;
    hazards?: Record<string, HazardState>;
    screens?: Record<string, ScreenState>;
}

export interface BattleLog {
    type: "info" | "damage" | "faint" | "switch" | "win" | "effect";
    message: string;
}

export interface StatusData {
    nameKo: string;
    effectTags: EffectTag[];
}

export interface BattleState {
    player: BattleSide;
    opponent: BattleSide;
    turn: number;
    weather?: string;
    weatherState?: TimedFieldEffect | null;
    field?: string;
    fieldState?: TimedFieldEffect | null;
    logs: BattleLog[];
    isFinished: boolean;
    winner?: "player" | "opponent";
    statusData?: Record<string, StatusData>; // 전역 상태이상 정의 데이터
}

export interface BattleAction {
    type: "move" | "switch";
    side: "player" | "opponent";
    moveIdx?: number;
    switchIdx?: number;
}
