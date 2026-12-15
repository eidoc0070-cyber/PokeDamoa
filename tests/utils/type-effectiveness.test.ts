import { describe, expect, it } from "bun:test";
import {
    ABILITY_EFFECT_DEFINITIONS,
    DEFENDER_EFFECT_DEFINITIONS,
    ITEM_EFFECT_DEFINITIONS,
} from "../../src/data/type-effects.js";
import { calculateTerastalStab, calculateTypeEffectiveness } from "../../src/utils/type-effectiveness.js";

describe("type-effects data & calculateTypeEffectiveness", () => {
    describe("1. 타입 변경·추가·제거 기술 (Showdown moves.ts / sim/pokemon.ts 근거)", () => {
        it("soak(물붓기): 방어자를 물 단일 타입으로 변경하고 기존 추가 타입을 초기화한다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "electric",
                defenderTypes: ["fire", "flying"],
                defenderEffects: ["forests_curse", "soak"],
            });
            expect(res.effectiveDefenderTypes).toEqual(["water"]);
            expect(res.baseMultiplier).toBe(2);
            expect(res.finalMultiplier).toBe(2);
        });

        it("magic_powder(마법가루): 방어자를 에스퍼 단일 타입으로 변경한다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "dark",
                defenderTypes: ["normal"],
                defenderEffects: ["magic_powder"],
            });
            expect(res.effectiveDefenderTypes).toEqual(["psychic"]);
            expect(res.baseMultiplier).toBe(2);
        });

        it("forests_curse(숲의저주) & trick_or_treat(핼러윈): 추가 타입 1슬롯만 사용하며 나중 것이 덮어쓴다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["normal"],
                defenderEffects: ["trick_or_treat", "forests_curse"],
            });
            expect(res.effectiveDefenderTypes).toEqual(["normal", "grass"]);
            expect(res.baseMultiplier).toBe(2);
        });

        it("forests_curse: 이미 풀 타입을 보유하고 있으면 무시된다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["grass", "poison"],
                defenderEffects: ["forests_curse"],
            });
            expect(res.effectiveDefenderTypes).toEqual(["grass", "poison"]);
            expect(res.reasons.some((r) => r.effect === "forests_curse" && r.status === "ignored")).toBe(true);
        });

        it("roost(날개쉬기): 비행 타입을 일시 제거한다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["fire", "flying"],
                defenderEffects: ["roost"],
            });
            expect(res.effectiveDefenderTypes).toEqual(["fire"]);
            expect(res.baseMultiplier).toBe(2);
        });
    });

    describe("2. 면역 해제 기술 및 공격자 특성", () => {
        it("smack_down(떨어뜨리기) & grounded(중력·뿌리박기): 불꽃/비행의 비행 면역만 해제하고 불꽃 2배는 그대로 곱한다", () => {
            for (const eff of ["smack_down", "grounded"]) {
                const res = calculateTypeEffectiveness({
                    attackType: "ground",
                    defenderTypes: ["fire", "flying"],
                    defenderEffects: [eff],
                });
                expect(res.baseMultiplier).toBe(2);
                expect(res.finalMultiplier).toBe(2);
            }
        });

        it("foresight(꿰뚫어보기) & odor_sleuth(냄새구별): 고스트 타입에 노말/격투 0배를 해제한다", () => {
            for (const eff of ["foresight", "odor_sleuth"]) {
                const resNormal = calculateTypeEffectiveness({
                    attackType: "normal",
                    defenderTypes: ["ghost"],
                    defenderEffects: [eff],
                });
                const resFighting = calculateTypeEffectiveness({
                    attackType: "fighting",
                    defenderTypes: ["ghost", "dark"],
                    defenderEffects: [eff],
                });
                expect(resNormal.baseMultiplier).toBe(1);
                expect(resFighting.baseMultiplier).toBe(2);
            }
        });

        it("miracle_eye(미라클아이): 악 타입에 에스퍼 0배를 해제한다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "psychic",
                defenderTypes: ["dark", "poison"],
                defenderEffects: ["miracle_eye"],
            });
            expect(res.baseMultiplier).toBe(2);
        });

        it("scrappy(배짱) & minds_eye(심안): 공격자 효과 필드로 고스트 면역을 해제한다", () => {
            for (const atkEff of ["scrappy", "minds_eye"]) {
                const res = calculateTypeEffectiveness({
                    attackType: "fighting",
                    defenderTypes: ["ghost"],
                    attackerEffects: [atkEff],
                });
                expect(res.baseMultiplier).toBe(1);
                expect(res.finalMultiplier).toBe(1);
            }
        });
    });

    describe("3. 면역·배율 특성 (abilities-data.json 기준)", () => {
        it("면역 특성들(부유/흙먹기/저수/마중물/축전/전기엔진/피뢰침/타오르는불꽃/노릇노릇바디/초식)은 해당 타입 0배를 반환한다", () => {
            const cases: Array<[string, "ground" | "water" | "electric" | "fire" | "grass"]> = [
                ["levitate", "ground"],
                ["earth_eater", "ground"],
                ["water_absorb", "water"],
                ["storm_drain", "water"],
                ["volt_absorb", "electric"],
                ["motor_drive", "electric"],
                ["lightning_rod", "electric"],
                ["flash_fire", "fire"],
                ["well_baked_body", "fire"],
                ["sap_sipper", "grass"],
            ];
            for (const [ability, atkType] of cases) {
                const res = calculateTypeEffectiveness({
                    attackType: atkType,
                    defenderTypes: ["normal"],
                    defenderAbility: ability,
                });
                expect(res.baseMultiplier).toBe(1);
                expect(res.finalMultiplier).toBe(0);
            }
        });

        it("dry_skin(건조피부): 물 0배, 불꽃 1.25배 보정", () => {
            const waterRes = calculateTypeEffectiveness({
                attackType: "water",
                defenderTypes: ["grass"],
                defenderAbility: "dry_skin",
            });
            expect(waterRes.baseMultiplier).toBe(0.5);
            expect(waterRes.finalMultiplier).toBe(0);

            const fireRes = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["grass"],
                defenderAbility: "dry_skin",
            });
            expect(fireRes.baseMultiplier).toBe(2);
            expect(fireRes.finalMultiplier).toBe(2.5);
        });

        it("두꺼운지방/내열/수포/정화의소금은 기본 상성과 분리해 최종 배율에 ×0.5를 적용한다", () => {
            const thickFat = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["grass", "ice"],
                defenderAbility: "thick_fat",
            });
            expect(thickFat.baseMultiplier).toBe(4);
            expect(thickFat.finalMultiplier).toBe(2);

            const heatproof = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["steel"],
                defenderAbility: "heatproof",
            });
            expect(heatproof.baseMultiplier).toBe(2);
            expect(heatproof.finalMultiplier).toBe(1);

            const waterBubble = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["water", "bug"],
                defenderAbility: "water_bubble",
            });
            expect(waterBubble.baseMultiplier).toBe(1);
            expect(waterBubble.finalMultiplier).toBe(0.5);

            const purifyingSalt = calculateTypeEffectiveness({
                attackType: "ghost",
                defenderTypes: ["rock"],
                defenderAbility: "purifying_salt",
            });
            expect(purifyingSalt.baseMultiplier).toBe(1);
            expect(purifyingSalt.finalMultiplier).toBe(0.5);
        });

        it("필터/하드록/프리즘아머는 효과가 굉장함(>1배)일 때만 ×0.75를 적용한다", () => {
            for (const ability of ["filter", "solid_rock", "prism_armor"]) {
                const superEff = calculateTypeEffectiveness({
                    attackType: "grass",
                    defenderTypes: ["water", "ground"],
                    defenderAbility: ability,
                });
                expect(superEff.baseMultiplier).toBe(4);
                expect(superEff.finalMultiplier).toBe(3);

                const neutral = calculateTypeEffectiveness({
                    attackType: "normal",
                    defenderTypes: ["water", "ground"],
                    defenderAbility: ability,
                });
                expect(neutral.baseMultiplier).toBe(1);
                expect(neutral.finalMultiplier).toBe(1);
            }
        });

        it("wonder_guard(불가사의부적): 2배 이상만 통과하고 1배·0.5배는 0배로 막는다", () => {
            const blocked1x = calculateTypeEffectiveness({
                attackType: "water",
                defenderTypes: ["bug", "ghost"],
                defenderAbility: "wonder_guard",
            });
            expect(blocked1x.baseMultiplier).toBe(1);
            expect(blocked1x.finalMultiplier).toBe(0);

            const blockedHalf = calculateTypeEffectiveness({
                attackType: "grass",
                defenderTypes: ["bug", "ghost"],
                defenderAbility: "wonder_guard",
            });
            expect(blockedHalf.baseMultiplier).toBe(0.5);
            expect(blockedHalf.finalMultiplier).toBe(0);

            const hit = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["bug", "ghost"],
                defenderAbility: "wonder_guard",
            });
            expect(hit.baseMultiplier).toBe(2);
            expect(hit.finalMultiplier).toBe(2);
        });
    });

    describe("4. 도구 (검은쇠구슬, 풍선, 겨냥표적)", () => {
        it("iron_ball(검은쇠구슬): 불꽃/비행에 땅 2배 적중", () => {
            const res = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["fire", "flying"],
                defenderItem: "iron_ball",
            });
            expect(res.baseMultiplier).toBe(2);
            expect(res.finalMultiplier).toBe(2);
        });

        it("air_balloon(풍선): 땅 공격 0배, 접지 상태면 무시됨", () => {
            const floating = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["electric"],
                defenderItem: "air_balloon",
            });
            expect(floating.finalMultiplier).toBe(0);

            const grounded = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["electric"],
                defenderItem: "air_balloon",
                defenderEffects: ["grounded"],
            });
            expect(grounded.finalMultiplier).toBe(2);
        });

        it("ring_target(겨냥표적): 모든 타입 상성 무효(0배)를 1배로 취급하되 특성 면역(부유)은 해제하지 않는다", () => {
            const electricVsGround = calculateTypeEffectiveness({
                attackType: "electric",
                defenderTypes: ["ground", "water"],
                defenderItem: "ring_target",
            });
            expect(electricVsGround.baseMultiplier).toBe(2);

            const groundVsFlying = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["fire", "flying"],
                defenderItem: "ring_target",
            });
            expect(groundVsFlying.baseMultiplier).toBe(2);

            const groundVsLevitate = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["electric"],
                defenderAbility: "levitate",
                defenderItem: "ring_target",
            });
            expect(groundVsLevitate.baseMultiplier).toBe(2);
            expect(groundVsLevitate.finalMultiplier).toBe(0);
        });
    });

    describe("5. 효과 조합 및 테라스탈 규칙", () => {
        it("부유 + 떨어뜨리기: 접지 상태가 되어 부유가 무시되고 땅 공격이 적중한다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["electric"],
                defenderAbility: "levitate",
                defenderEffects: ["smack_down"],
            });
            expect(res.baseMultiplier).toBe(2);
            expect(res.finalMultiplier).toBe(2);
            expect(res.reasons.some((r) => r.effect === "levitate" && r.status === "ignored")).toBe(true);
        });

        it("테라스탈 상태에서 soak, magic_powder, forests_curse, trick_or_treat, roost는 모두 무시됨 라벨을 반환한다", () => {
            const effects = ["soak", "magic_powder", "forests_curse", "trick_or_treat", "roost"];
            const res = calculateTypeEffectiveness({
                attackType: "electric",
                defenderTypes: ["ground", "flying"],
                teraType: "water",
                defenderEffects: effects,
            });
            expect(res.effectiveDefenderTypes).toEqual(["water"]);
            expect(res.baseMultiplier).toBe(2);
            for (const eff of effects) {
                const reason = res.reasons.find((r) => r.effect === eff);
                expect(reason?.status).toBe("ignored");
                expect(reason?.detail).toContain("효과 무시됨");
            }
        });

        it("불가사의부적 + 배짱(공격자): 노말/고스트에 격투 공격은 2배로 통과하고, 고스트 단일 타입에 노말 공격은 1배이므로 막힌다", () => {
            const passRes = calculateTypeEffectiveness({
                attackType: "fighting",
                defenderTypes: ["normal", "ghost"],
                defenderAbility: "wonder_guard",
                attackerEffects: ["scrappy"],
            });
            expect(passRes.baseMultiplier).toBe(2);
            expect(passRes.finalMultiplier).toBe(2);

            const blockRes = calculateTypeEffectiveness({
                attackType: "normal",
                defenderTypes: ["ghost"],
                defenderAbility: "wonder_guard",
                attackerEffects: ["scrappy"],
            });
            expect(blockRes.baseMultiplier).toBe(1);
            expect(blockRes.finalMultiplier).toBe(0);
        });

        it("스텔라 테라스탈은 방어 타입을 유지하고 미지원 안내를 반환한다", () => {
            const res = calculateTypeEffectiveness({
                attackType: "fighting",
                defenderTypes: ["normal"],
                teraType: "stellar",
            });
            expect(res.effectiveDefenderTypes).toEqual(["normal"]);
            expect(res.baseMultiplier).toBe(2);
            expect(res.teraNote).toContain("미지원");
        });

        it("테라스탈 상태에서도 방어 특성(부유, 두꺼운지방)은 유지된다", () => {
            const levitateTera = calculateTypeEffectiveness({
                attackType: "ground",
                defenderTypes: ["ghost", "poison"],
                defenderAbility: "levitate",
                teraType: "electric",
            });
            expect(levitateTera.effectiveDefenderTypes).toEqual(["electric"]);
            expect(levitateTera.baseMultiplier).toBe(2);
            expect(levitateTera.finalMultiplier).toBe(0);

            const thickFatTera = calculateTypeEffectiveness({
                attackType: "fire",
                defenderTypes: ["water", "ice"],
                defenderAbility: "thick_fat",
                teraType: "grass",
            });
            expect(thickFatTera.effectiveDefenderTypes).toEqual(["grass"]);
            expect(thickFatTera.baseMultiplier).toBe(2);
            expect(thickFatTera.finalMultiplier).toBe(1);
        });
    });

    describe("6. 일반 테라스탈 STAB (calculateTerastalStab)", () => {
        it("원래 타입만 일치: 1.5배", () => {
            expect(calculateTerastalStab("fire", ["fire", "flying"], "grass").multiplier).toBe(1.5);
        });

        it("테라 타입만 일치: 1.5배", () => {
            expect(calculateTerastalStab("grass", ["fire", "flying"], "grass").multiplier).toBe(1.5);
        });

        it("원래 타입과 테라 타입 둘 다 일치: 2.0배", () => {
            expect(calculateTerastalStab("fire", ["fire", "flying"], "fire").multiplier).toBe(2.0);
        });

        it("둘 다 불일치: 1.0배", () => {
            expect(calculateTerastalStab("ice", ["fire", "flying"], "grass").multiplier).toBe(1.0);
        });

        it("스텔라 테라스탈 STAB: 미지원 표기 및 원래 타입 기준만 반환", () => {
            const res = calculateTerastalStab("fire", ["fire", "flying"], "stellar");
            expect(res.supported).toBe(false);
            expect(res.note).toContain("미지원");
            expect(res.multiplier).toBe(1.5);
        });
    });

    describe("7. 데이터 테이블 세대 필드 확인", () => {
        it("모든 효과 정의가 9세대 기준 gen 필드를 가진다", () => {
            for (const def of [
                ...Object.values(DEFENDER_EFFECT_DEFINITIONS),
                ...Object.values(ABILITY_EFFECT_DEFINITIONS),
                ...Object.values(ITEM_EFFECT_DEFINITIONS),
            ]) {
                expect(def.gen).toBe(9);
            }
        });
    });
});
