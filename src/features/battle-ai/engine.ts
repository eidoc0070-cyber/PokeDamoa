import type { MoveData } from "../../data/pokeapi.js";
import {
    calculateBaseDamage,
    calculateDamageRolls,
    calculateStabMultiplier,
    calculateTypeMultiplier,
    getRankMultiplier,
} from "../../utils/pokemon-math.js";
import { evaluateCondition, sanitizeEffectTags } from "./effects.js";
import type { BattleAction, BattlePokemon, BattleSide, BattleState, EffectTag, EventHook } from "./types.js";
import { BATTLE_AI_TYPE_MATCHUPS } from "./types.js";

/**
 * 배틀 엔진의 메인 진입점. 한 턴의 행동을 처리합니다.
 */
export function executeTurn(state: BattleState, playerAction: BattleAction, opponentAction: BattleAction): BattleState {
    const newState = JSON.parse(JSON.stringify(state)) as BattleState;

    // 0. 턴 시작 훅
    triggerGlobalHook(newState, "onTurnStart");

    // 1. 행동 우선순위 결정 (onStatCalc 훅 발동 가능)
    const firstSide = determineOrder(newState, playerAction, opponentAction);
    const actions = firstSide === "player" ? [playerAction, opponentAction] : [opponentAction, playerAction];

    // 2. 행동 순차 실행
    for (const action of actions) {
        if (newState.isFinished) break;
        processAction(newState, action);
        checkWinCondition(newState);
    }

    // 3. 턴 종료 처리 (onTurnEnd 훅 + 지속 턴 감소/만료)
    if (!newState.isFinished) {
        triggerGlobalHook(newState, "onTurnEnd");
        processTurnEndStates(newState);
        checkWinCondition(newState);
    }

    newState.turn += 1;
    return newState;
}

/**
 * 전역 훅을 실행합니다. (양쪽 포켓몬 모두 해당)
 */
function triggerGlobalHook(state: BattleState, hook: EventHook, context: any = {}) {
    // 플레이어 측 효과 실행
    const pActive = state.player.team[state.player.activeIdx];
    if (pActive) executeEffects(state, pActive, hook, context);

    // 상대방 측 효과 실행
    const oActive = state.opponent.team[state.opponent.activeIdx];
    if (oActive) executeEffects(state, oActive, hook, context);
}

function canUseEffect(state: BattleState, pokemon: BattlePokemon, effect: EffectTag): boolean {
    const usage = pokemon.effectUsage?.[effect.id];
    if (!usage) return true;
    if (effect.maxUses !== undefined && usage.totalUses >= effect.maxUses) return false;
    if (effect.oncePerTurn && usage.lastTurnUsed === state.turn && usage.turnUses >= 1) return false;
    return true;
}

function recordEffectUsage(state: BattleState, pokemon: BattlePokemon, effect: EffectTag) {
    if (!pokemon.effectUsage) pokemon.effectUsage = {};
    const prev = pokemon.effectUsage[effect.id] || { totalUses: 0, turnUses: 0 };
    const isSameTurn = prev.lastTurnUsed === state.turn;
    pokemon.effectUsage[effect.id] = {
        totalUses: prev.totalUses + 1,
        turnUses: isSameTurn ? prev.turnUses + 1 : 1,
        lastTurnUsed: state.turn,
    };
}

/**
 * 특정 포켓몬의 활성 효과들을 특정 타이밍에 실행합니다.
 * (특성, 도구, 기술 효과 + 상태이상 + 날씨/필드 효과 포함)
 */
export function executeEffects(state: BattleState, pokemon: BattlePokemon, hook: EventHook, context: any = {}) {
    const opponent =
        pokemon === state.player.team[state.player.activeIdx]
            ? state.opponent.team[state.opponent.activeIdx]
            : state.player.team[state.player.activeIdx];

    // 1. 포켓몬 자체의 효과 태그 (특성, 도구 등)
    let allTags = sanitizeEffectTags(pokemon.effectTags);

    // 2. 상태이상에 의한 효과 태그 추가
    if (pokemon.status && state.statusData) {
        const statusKey = pokemon.status.toLowerCase();
        const statusDef = state.statusData[statusKey];
        if (statusDef?.effectTags) {
            allTags = [...allTags, ...sanitizeEffectTags(statusDef.effectTags)];
        } else {
            for (const key in state.statusData) {
                if ((state.statusData[key] as any).alias === statusKey) {
                    const realStatus = state.statusData[key];
                    if (realStatus?.effectTags) {
                        allTags = [...allTags, ...sanitizeEffectTags(realStatus.effectTags)];
                    }
                    break;
                }
            }
        }
    }

    // 3. 날씨/필드 효과 태그 추가
    if (state.weatherState?.effectTags) {
        allTags = [...allTags, ...sanitizeEffectTags(state.weatherState.effectTags)];
    }
    if (state.fieldState?.effectTags) {
        allTags = [...allTags, ...sanitizeEffectTags(state.fieldState.effectTags)];
    }

    const effects = allTags
        .filter((tag) => {
            if (tag.trigger !== hook) return false;
            if (context.ignoreAbility && tag.sourceType === "ability") return false;
            return true;
        })
        .sort((a, b) => (b.priority || 0) - (a.priority || 0));

    for (const effect of effects) {
        if (!canUseEffect(state, pokemon, effect)) continue;
        if (checkCondition(state, pokemon, opponent, effect, context)) {
            applyEffect(state, pokemon, opponent, effect, context);
            recordEffectUsage(state, pokemon, effect);
        }
    }
}

/**
 * 능력치 계산 (랭크 보정 및 onStatCalc 훅 적용)
 */
export function calculateFinalStat(state: BattleState, pokemon: BattlePokemon, statName: string): number {
    if (statName === "hp") return pokemon.currentHp;

    const baseStat = pokemon.calculatedStats[statName as keyof typeof pokemon.calculatedStats] || 0;
    const multiplier = getRankMultiplier(pokemon.ranks[statName as keyof typeof pokemon.ranks] || 0);

    // onStatCalc 훅을 통한 추가 보정 (마비 스피드 감소 등)
    const context = { stat: statName, multiplier: 1.0 };
    executeEffects(state, pokemon, "onStatCalc", context);

    return baseStat * multiplier * context.multiplier;
}

/**
 * 효과의 발동 조건을 체크합니다.
 */
function checkCondition(
    state: BattleState,
    pokemon: BattlePokemon,
    opponent: BattlePokemon | undefined,
    effect: EffectTag,
    context: any,
): boolean {
    return evaluateCondition(state, pokemon, opponent, effect.condition, context);
}

/**
 * 실제 효과 동작을 수행합니다.
 */
function applyEffect(
    state: BattleState,
    pokemon: BattlePokemon,
    opponent: BattlePokemon | undefined,
    effect: EffectTag,
    context: any,
) {
    // 진영/필드 대상 액션은 target(포켓몬) 없이도 실행
    if (effect.target === "side" || effect.target === "opponent_side" || effect.target === "field") {
        switch (effect.action) {
            case "set_weather":
                state.weather = effect.params.weather;
                state.weatherState = {
                    id: effect.params.weather,
                    turnsRemaining: effect.params.turns ?? effect.duration ?? 5,
                    effectTags: effect.params.effectTags ? sanitizeEffectTags(effect.params.effectTags) : [],
                };
                state.logs.push({ type: "effect", message: `날씨가 ${state.weather}(으)로 변했다!` });
                return;
            case "set_field":
                state.field = effect.params.field;
                state.fieldState = {
                    id: effect.params.field,
                    turnsRemaining: effect.params.turns ?? effect.duration ?? 5,
                    effectTags: effect.params.effectTags ? sanitizeEffectTags(effect.params.effectTags) : [],
                };
                state.logs.push({ type: "effect", message: `필드가 ${state.field}(으)로 변했다!` });
                return;
            case "set_hazard": {
                const targetSide = getTargetSide(state, pokemon, effect.target);
                if (targetSide) {
                    if (!targetSide.hazards) targetSide.hazards = {};
                    const hId = effect.params.hazard;
                    const maxLayers = effect.params.maxLayers ?? 1;
                    const existing = targetSide.hazards[hId];
                    if (!existing) {
                        targetSide.hazards[hId] = {
                            id: hId,
                            layers: 1,
                            maxLayers,
                            effectTags: effect.params.effectTags ? sanitizeEffectTags(effect.params.effectTags) : [],
                        };
                        state.logs.push({ type: "effect", message: `${targetSide.name} 진영에 ${hId}이(가) 깔렸다!` });
                    } else if (existing.layers < (existing.maxLayers ?? maxLayers)) {
                        existing.layers += 1;
                        state.logs.push({
                            type: "effect",
                            message: `${targetSide.name} 진영의 ${hId}이(가) 겹쳐졌다!`,
                        });
                    }
                }
                return;
            }
            case "clear_hazard": {
                const targetSide = getTargetSide(state, pokemon, effect.target);
                if (targetSide?.hazards) {
                    targetSide.hazards = {};
                    state.logs.push({ type: "effect", message: `${targetSide.name} 진영의 장판이 제거되었다!` });
                }
                return;
            }
            case "set_screen": {
                const targetSide = getTargetSide(state, pokemon, effect.target);
                if (targetSide) {
                    if (!targetSide.screens) targetSide.screens = {};
                    const sId = effect.params.screen;
                    targetSide.screens[sId] = {
                        id: sId,
                        turnsRemaining: effect.params.turns ?? effect.duration ?? 5,
                        effectTags: effect.params.effectTags ? sanitizeEffectTags(effect.params.effectTags) : [],
                    };
                    state.logs.push({ type: "effect", message: `${targetSide.name} 진영에 ${sId}이(가) 쳐졌다!` });
                }
                return;
            }
        }
    }

    const target = getTarget(state, pokemon, opponent, effect.target);
    if (!target) return;

    switch (effect.action) {
        case "modify_rank": {
            const { stat, stage } = effect.params;
            target.ranks[stat as keyof typeof target.ranks] = Math.max(
                -6,
                Math.min(6, (target.ranks[stat as keyof typeof target.ranks] || 0) + stage),
            );
            state.logs.push({
                type: "effect",
                message: `${target.data.nameKo}의 ${stat}이(가) ${stage > 0 ? "올랐다!" : "떨어졌다!"}`,
            });
            break;
        }
        case "modify_stat":
            if (context.stat === effect.params.stat) {
                context.multiplier *= effect.params.multiplier;
            }
            break;
        case "modify_damage":
            if (context.damageMod !== undefined) {
                context.damageMod *= effect.params.multiplier;
            }
            break;
        case "modify_type_matchup":
            if (context.typeMult !== undefined) {
                if (effect.params.override !== undefined) {
                    context.typeMult = effect.params.override;
                } else if (effect.params.multiplier !== undefined) {
                    context.typeMult *= effect.params.multiplier;
                }
            }
            break;
        case "nullify_move":
            if (context) {
                context.nullified = true;
                if (effect.params?.message) {
                    state.logs.push({
                        type: "effect",
                        message: effect.params.message.replace("{name}", target.data.nameKo),
                    });
                }
            }
            break;
        case "survive_lethal":
            if (context) {
                context.surviveLethal = true;
                if (effect.params?.message) {
                    state.logs.push({
                        type: "effect",
                        message: effect.params.message.replace("{name}", target.data.nameKo),
                    });
                }
            }
            break;
        case "restrict_move":
            if (context) {
                context.restricted = true;
                if (effect.params?.message) {
                    state.logs.push({
                        type: "effect",
                        message: effect.params.message.replace("{name}", target.data.nameKo),
                    });
                }
            }
            break;
        case "ignore_ability":
            if (context) {
                context.ignoreAbility = true;
            }
            break;
        case "heal": {
            const healAmount = Math.floor(target.maxHp * (effect.params.percent / 100));
            target.currentHp = Math.min(target.maxHp, target.currentHp + healAmount);
            state.logs.push({ type: "effect", message: `${target.data.nameKo}의 HP가 회복되었다!` });
            break;
        }
        case "damage": {
            const dmgAmount = Math.floor(target.maxHp * (effect.params.percent / 100));
            target.currentHp = Math.max(0, target.currentHp - dmgAmount);
            state.logs.push({ type: "effect", message: `${target.data.nameKo}은(는) 데미지를 입었다!` });
            if (target.currentHp <= 0) {
                target.isFainted = true;
                state.logs.push({ type: "faint", message: `${target.data.nameKo}은(는) 쓰러졌다!` });
            }
            break;
        }
        case "apply_status":
            if (!target.status) {
                target.status = effect.params.status;
                const statusKey = target.status || "";
                const defaultTurns = statusKey === "sleep" ? Math.floor(Math.random() * 3) + 1 : undefined;
                target.statusState = {
                    id: statusKey,
                    turnsRemaining: effect.params.turns ?? effect.duration ?? defaultTurns,
                    counter: statusKey === "toxic" || statusKey === "badly_poisoned" ? 1 : 0,
                };
                const statusName = (statusKey && state.statusData?.[statusKey]?.nameKo) || target.status;
                state.logs.push({
                    type: "effect",
                    message: `${target.data.nameKo}은(는) ${statusName} 상태가 되었다!`,
                });
            }
            break;
        case "cure_status":
            if (target.status) {
                const oldStatus = target.status;
                target.status = null;
                target.statusState = null;
                state.logs.push({ type: "effect", message: `${target.data.nameKo}의 ${oldStatus} 상태가 회복되었다!` });
            }
            break;
        case "apply_volatile": {
            if (!target.volatileStatuses) target.volatileStatuses = {};
            const vId = effect.params.status;
            if (
                vId &&
                (!target.volatileStatuses[vId] || effect.stackPolicy === "refresh" || effect.stackPolicy === "replace")
            ) {
                const defaultTurns = vId === "confusion" ? Math.floor(Math.random() * 4) + 1 : effect.duration;
                target.volatileStatuses[vId] = {
                    id: vId,
                    turnsRemaining: effect.params.turns ?? defaultTurns,
                    counter: 0,
                    lockedMoveId: effect.params.lockedMoveId ?? context.move?.id,
                };
                if (effect.params.message) {
                    state.logs.push({
                        type: "effect",
                        message: effect.params.message.replace("{name}", target.data.nameKo),
                    });
                }
            }
            break;
        }
        case "cure_volatile": {
            const vId = effect.params.status;
            if (target.volatileStatuses?.[vId]) {
                delete target.volatileStatuses[vId];
            }
            break;
        }
        case "drain":
            if (context.damageDealt) {
                const drainHp = Math.max(1, Math.floor(context.damageDealt * (effect.params.percent / 100)));
                target.currentHp = Math.min(target.maxHp, target.currentHp + drainHp);
                state.logs.push({ type: "effect", message: `${target.data.nameKo}은(는) 상대의 HP를 흡수했다!` });
            }
            break;
        case "recoil":
            if (context.damageDealt) {
                const recoilHp = Math.max(1, Math.floor(context.damageDealt * (effect.params.percent / 100)));
                target.currentHp = Math.max(0, target.currentHp - recoilHp);
                state.logs.push({ type: "effect", message: `${target.data.nameKo}은(는) 반동 데미지를 입었다!` });
                if (target.currentHp <= 0) {
                    target.isFainted = true;
                    state.logs.push({ type: "faint", message: `${target.data.nameKo}은(는) 쓰러졌다!` });
                }
            }
            break;
        case "set_weather":
        case "set_field":
        case "set_hazard":
        case "clear_hazard":
        case "set_screen":
            break;
        case "prevent_action":
            if (context) {
                context.cancel = true;
                if (effect.params.message) {
                    state.logs.push({
                        type: "effect",
                        message: effect.params.message.replace("{name}", target.data.nameKo),
                    });
                }
            }
            break;
        case "custom":
            // 특수 로직 처리 (함수 주입 등 향후 확장)
            break;
    }
}

function getTargetSide(state: BattleState, pokemon: BattlePokemon, targetType: string): BattleSide | undefined {
    const isPlayer = state.player.team.includes(pokemon);
    if (targetType === "side") return isPlayer ? state.player : state.opponent;
    if (targetType === "opponent_side") return isPlayer ? state.opponent : state.player;
    return undefined;
}

function getTarget(
    _state: BattleState,
    pokemon: BattlePokemon,
    opponent: BattlePokemon | undefined,
    targetType: string,
): BattlePokemon | undefined {
    if (targetType === "self") return pokemon;
    if (targetType === "opponent") return opponent;
    return undefined;
}

/**
 * 행동 순서를 결정합니다 (우선도 -> 스피드).
 */
function determineOrder(state: BattleState, pAction: BattleAction, oAction: BattleAction): "player" | "opponent" {
    const getPriority = (action: BattleAction, side: BattleSide) => {
        if (action.type === "switch") return 1000;
        const poke = side.team[side.activeIdx];
        if (!poke) return 0;
        const move = action.moveIdx !== undefined ? poke.moves[action.moveIdx] : null;
        return move?.priority || 0;
    };

    const pPrio = getPriority(pAction, state.player);
    const oPrio = getPriority(oAction, state.opponent);

    if (pPrio !== oPrio) return pPrio > oPrio ? "player" : "opponent";

    const pActive = state.player.team[state.player.activeIdx];
    const oActive = state.opponent.team[state.opponent.activeIdx];

    if (!pActive || !oActive) return pActive ? "player" : "opponent";

    const pSpe = calculateFinalStat(state, pActive, "spe");
    const oSpe = calculateFinalStat(state, oActive, "spe");

    if (pSpe !== oSpe) return pSpe > oSpe ? "player" : "opponent";
    return Math.random() > 0.5 ? "player" : "opponent";
}

/**
 * 단일 행동(교체 또는 기술 사용)을 처리합니다.
 */
function processAction(state: BattleState, action: BattleAction) {
    const side = action.side === "player" ? state.player : state.opponent;
    const opponentSide = action.side === "player" ? state.opponent : state.player;
    const attacker = side.team[side.activeIdx];
    const defender = opponentSide.team[opponentSide.activeIdx];

    if (!attacker || !defender) return;

    if (action.type === "switch") {
        handleSwitch(state, side, action.switchIdx ?? -1);
        return;
    }

    if (attacker.isFainted) return;

    if (action.type === "move") {
        const move = action.moveIdx !== undefined ? attacker.moves[action.moveIdx] : null;
        if (!move) return;

        performMove(state, side, opponentSide, move);
    }
}

/**
 * 교체 로직을 처리합니다. (Hook: onEntry, onSwitchOut)
 */
function applyEntryHazards(state: BattleState, side: BattleSide, poke: BattlePokemon) {
    if (!side.hazards || poke.isFainted) return;
    const isFlying = poke.data.types.includes("flying" as any);

    for (const key of Object.keys(side.hazards)) {
        const hazard = side.hazards[key];
        if (!hazard) continue;

        if (hazard.effectTags && hazard.effectTags.length > 0) {
            for (const tag of hazard.effectTags) {
                if (checkCondition(state, poke, undefined, tag, { hazard })) {
                    applyEffect(state, poke, undefined, tag, { hazard });
                }
            }
            continue;
        }

        if (key === "stealth_rock") {
            const mult = calculateTypeMultiplier("rock", poke.data.types, BATTLE_AI_TYPE_MATCHUPS as any);
            const dmg = Math.max(1, Math.floor((poke.maxHp * mult) / 8));
            poke.currentHp = Math.max(0, poke.currentHp - dmg);
            state.logs.push({
                type: "damage",
                message: `${poke.data.nameKo}은(는) 뾰족한 바위에 찔렸다! (${dmg} 데미지)`,
            });
            if (poke.currentHp <= 0) {
                poke.isFainted = true;
                state.logs.push({ type: "faint", message: `${poke.data.nameKo}은(는) 쓰러졌다!` });
                executeEffects(state, poke, "onFaint");
            }
        } else if (key === "spikes" && !isFlying) {
            const fractions = [0, 8, 6, 4];
            const denom = fractions[Math.min(3, hazard.layers)] || 8;
            const dmg = Math.max(1, Math.floor(poke.maxHp / denom));
            poke.currentHp = Math.max(0, poke.currentHp - dmg);
            state.logs.push({
                type: "damage",
                message: `${poke.data.nameKo}은(는) 압정 데미지를 입었다! (${dmg} 데미지)`,
            });
            if (poke.currentHp <= 0) {
                poke.isFainted = true;
                state.logs.push({ type: "faint", message: `${poke.data.nameKo}은(는) 쓰러졌다!` });
                executeEffects(state, poke, "onFaint");
            }
        } else if (key === "sticky_web" && !isFlying) {
            poke.ranks.spe = Math.max(-6, (poke.ranks.spe || 0) - 1);
            state.logs.push({ type: "effect", message: `${poke.data.nameKo}의 스피드가 떨어졌다!` });
        }
    }
}

function handleSwitch(state: BattleState, side: BattleSide, nextIdx: number) {
    const oldPoke = side.team[side.activeIdx];
    const nextPoke = side.team[nextIdx];

    if (nextIdx === -1 || !nextPoke || nextPoke.isFainted) return;

    // onSwitchOut 발동 및 일시적 상태 초기화
    if (oldPoke) {
        executeEffects(state, oldPoke, "onSwitchOut");
        oldPoke.volatileStatuses = {};
        oldPoke.lastMoveId = null;
    }

    const oldName = oldPoke?.data.nameKo || "포켓몬";
    side.activeIdx = nextIdx;
    const newName = nextPoke.data.nameKo;

    state.logs.push({
        type: "switch",
        message: `${side.name}은(는) ${oldPoke?.isFainted ? "" : `${oldName}을(를) 불러들이고 `}${newName}을(를) 내보냈다!`,
    });

    // 장판 효과 적용
    applyEntryHazards(state, side, nextPoke);

    // onEntry 발동 (예: 위협)
    if (!nextPoke.isFainted) {
        executeEffects(state, nextPoke, "onEntry");
    }
}

/**
 * 명중률 및 회피율 랭크를 반영하여 기술 명중 여부를 계산합니다.
 */
function checkAccuracy(attacker: BattlePokemon, defender: BattlePokemon, move: MoveData): boolean {
    if ((move.accuracy as any) === true || move.accuracy === undefined || move.accuracy === null) return true;
    const accStage = Math.max(-6, Math.min(6, (attacker.ranks.accuracy || 0) - (defender.ranks.evasion || 0)));
    const accMultiplier = accStage >= 0 ? (3 + accStage) / 3 : 3 / (3 - accStage);
    const finalAcc = move.accuracy * accMultiplier;
    return Math.random() * 100 <= finalAcc;
}

function checkVolatileBeforeMove(state: BattleState, attacker: BattlePokemon, move: MoveData): boolean {
    const volatiles = attacker.volatileStatuses || {};

    if (volatiles.flinch) {
        state.logs.push({ type: "info", message: `${attacker.data.nameKo}은(는) 풀죽어서 움직일 수 없다!` });
        return false;
    }

    if (volatiles.taunt && move.category === "status") {
        state.logs.push({ type: "info", message: `${attacker.data.nameKo}은(는) 도발에 걸려 변화기를 쓸 수 없다!` });
        return false;
    }

    if (attacker.status === "sleep") {
        const turns = attacker.statusState?.turnsRemaining ?? 0;
        if (turns > 0) {
            if (attacker.statusState) attacker.statusState.turnsRemaining = turns - 1;
            state.logs.push({ type: "info", message: `${attacker.data.nameKo}은(는) 쿨쿨 잠들어 있다...` });
            return false;
        }
        attacker.status = null;
        attacker.statusState = null;
        state.logs.push({ type: "info", message: `${attacker.data.nameKo}은(는) 눈을 떴다!` });
    }

    if (volatiles.confusion) {
        const turns = volatiles.confusion.turnsRemaining ?? 0;
        if (turns <= 0) {
            delete volatiles.confusion;
            state.logs.push({ type: "info", message: `${attacker.data.nameKo}의 혼란이 풀렸다!` });
        } else {
            volatiles.confusion.turnsRemaining = turns - 1;
            state.logs.push({ type: "info", message: `${attacker.data.nameKo}은(는) 혼란에 빠져 있다!` });
            if (Math.random() < 1 / 3) {
                const atk = calculateFinalStat(state, attacker, "atk");
                const def = calculateFinalStat(state, attacker, "def");
                const selfDmg = Math.max(1, Math.floor(calculateBaseDamage(attacker.level, 40, atk, def)));
                attacker.currentHp = Math.max(0, attacker.currentHp - selfDmg);
                state.logs.push({ type: "damage", message: `영문도 모르고 자신을 공격했다! (${selfDmg} 데미지)` });
                if (attacker.currentHp <= 0) {
                    attacker.isFainted = true;
                    state.logs.push({ type: "faint", message: `${attacker.data.nameKo}은(는) 쓰러졌다!` });
                    executeEffects(state, attacker, "onFaint");
                }
                return false;
            }
        }
    }

    return true;
}

/**
 * 기술 실행 메인 로직입니다. (Hook: onMoveValidate, onBeforeMove, onTypeCalc, onDamageCalc, onBeforeDamage, onAfterMove)
 */
function performMove(state: BattleState, attackerSide: BattleSide, defenderSide: BattleSide, move: MoveData) {
    const attacker = attackerSide.team[attackerSide.activeIdx];
    const defender = defenderSide.team[defenderSide.activeIdx];

    if (!attacker || !defender) return;

    // onMoveValidate (기술 사용 제한: 구애시리즈, 돌격조끼 등)
    const validateContext = { move, restricted: false };
    executeEffects(state, attacker, "onMoveValidate", validateContext);
    if (validateContext.restricted) return;

    // 일시적 상태/잠듦/혼란/풀죽음 체크
    if (!checkVolatileBeforeMove(state, attacker, move)) return;

    // onBeforeMove (예: 마비 행동 불가 등)
    const moveContext = { cancel: false, move, ignoreAbility: false };
    executeEffects(state, attacker, "onBeforeMove", moveContext);
    if (moveContext.cancel) return;

    state.logs.push({ type: "info", message: `${attackerSide.name}의 ${attacker.data.nameKo}! ${move.nameKo} 사용!` });
    attacker.lastMoveId = move.id;

    // 명중 여부 체크
    if (!checkAccuracy(attacker, defender, move)) {
        state.logs.push({
            type: "info",
            message: `${attackerSide.name}의 ${attacker.data.nameKo}의 공격은 맞지 않았다!`,
        });
        return;
    }

    // 타입 상성 및 무효화 판정 (onTypeCalc)
    const baseTypeMult = calculateTypeMultiplier(move.type, defender.data.types, BATTLE_AI_TYPE_MATCHUPS as any);
    const typeContext = {
        move,
        typeMult: baseTypeMult,
        nullified: false,
        ignoreAbility: moveContext.ignoreAbility,
    };
    executeEffects(state, attacker, "onTypeCalc", typeContext);
    executeEffects(state, defender, "onTypeCalc", typeContext);

    if (typeContext.nullified || (move.power && move.power > 0 && typeContext.typeMult === 0)) {
        if (!typeContext.nullified) {
            state.logs.push({ type: "info", message: `효과가 없는 것 같다.` });
        }
        return;
    }

    let actualDamage = 0;
    if (move.power && move.power > 0) {
        const damage = calculateMoveDamage(
            state,
            attacker,
            defender,
            defenderSide,
            move,
            typeContext.typeMult,
            typeContext.ignoreAbility,
        );
        actualDamage = damage.actual;
        applyDamage(state, defenderSide, damage.actual, damage.typeMult, move, typeContext.ignoreAbility);
    }

    const effectContext = { move, damageDealt: actualDamage };

    // 기술 자체의 효과 태그 실행
    if (move.effectTags && move.effectTags.length > 0) {
        for (const tag of sanitizeEffectTags(move.effectTags)) {
            const isAppropriateTrigger = !tag.trigger || tag.trigger === "onAfterMove";
            if (isAppropriateTrigger && checkCondition(state, attacker, defender, tag, effectContext)) {
                applyEffect(state, attacker, defender, tag, effectContext);
            }
        }
    } else if (!move.power || move.power <= 0) {
        state.logs.push({ type: "info", message: `그러나 아무 일도 일어나지 않았다.` });
    }

    // onAfterMove (포켓몬이 가진 특성/도구 등의 후속 효과)
    executeEffects(state, attacker, "onAfterMove", effectContext);
}

/**
 * 실전 데미지 공식을 사용하여 데미지를 계산합니다. (Hook: onDamageCalc)
 */
function calculateMoveDamage(
    state: BattleState,
    attacker: BattlePokemon,
    defender: BattlePokemon,
    defenderSide: BattleSide,
    move: MoveData,
    typeMult: number,
    ignoreAbility = false,
) {
    const category = move.category;

    // 급소 판정 (기본 1/24)
    const isCrit = Math.random() < 1 / 24;
    if (isCrit) {
        state.logs.push({ type: "info", message: `급소에 맞았다!` });
    }

    // 공격/방어 능력치 결정 (onStatCalc 적용됨)
    const atkStat =
        category === "special"
            ? calculateFinalStat(state, attacker, "spa")
            : calculateFinalStat(state, attacker, "atk");

    const defStat =
        category === "special"
            ? calculateFinalStat(state, defender, "spd")
            : calculateFinalStat(state, defender, "def");

    const stab = calculateStabMultiplier(move.type, attacker.data.types);

    // onDamageCalc (특성, 도구, 날씨, 필드 보정)
    const context = { damageMod: isCrit ? 1.5 : 1.0, move, isCrit, ignoreAbility };
    executeEffects(state, attacker, "onDamageCalc", context);
    executeEffects(state, defender, "onDamageCalc", context);

    // 진영 벽(리플렉터/빛의장막) 보정 (급소 시 무시)
    if (!isCrit && defenderSide.screens) {
        if (category === "physical" && defenderSide.screens.reflect) {
            context.damageMod *= 0.5;
        } else if (category === "special" && defenderSide.screens.light_screen) {
            context.damageMod *= 0.5;
        }
    }

    const baseDmg = calculateBaseDamage(attacker.level, move.power || 0, atkStat, defStat);
    const rolls = calculateDamageRolls(baseDmg, stab * context.damageMod, typeMult);
    const actual = rolls[Math.floor(Math.random() * rolls.length)] || 0;

    return { actual, typeMult };
}

/**
 * 계산된 데미지를 실제 HP에 반영합니다. (Hook: onBeforeDamage, onAfterDamage, onFaint)
 */
function applyDamage(
    state: BattleState,
    defenderSide: BattleSide,
    damage: number,
    typeMult: number,
    move?: MoveData,
    ignoreAbility = false,
) {
    const defender = defenderSide.team[defenderSide.activeIdx];
    if (!defender) return;

    let finalDamage = damage;
    const beforeDmgContext = {
        incomingDamage: finalDamage,
        move,
        surviveLethal: false,
        ignoreAbility,
    };
    executeEffects(state, defender, "onBeforeDamage", beforeDmgContext);

    if (beforeDmgContext.surviveLethal && finalDamage >= defender.currentHp && defender.currentHp > 1) {
        finalDamage = defender.currentHp - 1;
    }

    defender.currentHp = Math.max(0, defender.currentHp - finalDamage);
    state.logs.push({
        type: "damage",
        message: `${defenderSide.name}의 ${defender.data.nameKo}에게 ${finalDamage}의 데미지!`,
    });

    if (typeMult > 1) state.logs.push({ type: "info", message: `효과가 굉장했다!` });
    else if (typeMult < 1 && typeMult > 0) state.logs.push({ type: "info", message: `효과가 별로인 듯하다...` });
    else if (typeMult === 0) state.logs.push({ type: "info", message: `효과가 없는 것 같다.` });

    executeEffects(state, defender, "onAfterDamage", { damageDealt: finalDamage, move });

    if (defender.currentHp <= 0) {
        defender.isFainted = true;
        state.logs.push({ type: "faint", message: `${defenderSide.name}의 ${defender.data.nameKo}은(는) 쓰러졌다!` });
        executeEffects(state, defender, "onFaint");
    }
}

function processTurnEndStates(state: BattleState) {
    // 1. 양측 액티브 포켓몬 턴 종료 상태 처리 (맹독 누적, 풀죽음 해제, 도발 턴 감소)
    for (const side of [state.player, state.opponent]) {
        const poke = side.team[side.activeIdx];
        if (poke && !poke.isFainted) {
            if (poke.status === "toxic" || poke.status === "badly_poisoned") {
                const counter = poke.statusState?.counter ?? 1;
                const dmg = Math.max(1, Math.floor((poke.maxHp * counter) / 16));
                poke.currentHp = Math.max(0, poke.currentHp - dmg);
                if (poke.statusState) poke.statusState.counter = counter + 1;
                state.logs.push({
                    type: "damage",
                    message: `${poke.data.nameKo}은(는) 맹독 데미지를 입었다! (${dmg} 데미지)`,
                });
                if (poke.currentHp <= 0) {
                    poke.isFainted = true;
                    state.logs.push({ type: "faint", message: `${poke.data.nameKo}은(는) 쓰러졌다!` });
                    executeEffects(state, poke, "onFaint");
                }
            }

            if (poke.volatileStatuses) {
                delete poke.volatileStatuses.flinch;
                if (poke.volatileStatuses.taunt) {
                    const rem = (poke.volatileStatuses.taunt.turnsRemaining ?? 1) - 1;
                    if (rem <= 0) {
                        delete poke.volatileStatuses.taunt;
                        state.logs.push({ type: "info", message: `${poke.data.nameKo}의 도발이 풀렸다!` });
                    } else {
                        poke.volatileStatuses.taunt.turnsRemaining = rem;
                    }
                }
            }
        }

        // 진영 벽 턴 감소
        if (side.screens) {
            for (const sKey of Object.keys(side.screens)) {
                const scr = side.screens[sKey];
                if (!scr) continue;
                scr.turnsRemaining -= 1;
                if (scr.turnsRemaining <= 0) {
                    delete side.screens[sKey];
                    state.logs.push({ type: "info", message: `${side.name} 진영의 ${sKey}이(가) 사라졌다!` });
                }
            }
        }
    }

    // 2. 날씨/필드 턴 감소 및 만료
    if (state.weatherState) {
        state.weatherState.turnsRemaining -= 1;
        if (state.weatherState.turnsRemaining <= 0) {
            const oldW = state.weatherState.id;
            state.weatherState = null;
            delete state.weather;
            state.logs.push({ type: "info", message: `날씨 ${oldW}이(가) 원래대로 돌아왔다!` });
        }
    }
    if (state.fieldState) {
        state.fieldState.turnsRemaining -= 1;
        if (state.fieldState.turnsRemaining <= 0) {
            const oldF = state.fieldState.id;
            state.fieldState = null;
            delete state.field;
            state.logs.push({ type: "info", message: `필드 ${oldF}이(가) 사라졌다!` });
        }
    }
}

/**
 * 배틀 종료 조건을 체크합니다.
 */
function checkWinCondition(state: BattleState) {
    const playerAllFainted = state.player.team.every((p) => p.isFainted);
    const opponentAllFainted = state.opponent.team.every((p) => p.isFainted);

    if (opponentAllFainted) {
        state.isFinished = true;
        state.winner = "player";
        state.logs.push({ type: "win", message: `상대의 포켓몬이 모두 쓰러졌다! 당신의 승리!` });
    } else if (playerAllFainted) {
        state.isFinished = true;
        state.winner = "opponent";
        state.logs.push({ type: "win", message: `당신의 포켓몬이 모두 쓰러졌다! 당신의 패배...` });
    }
}
