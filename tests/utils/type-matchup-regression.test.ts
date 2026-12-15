import { describe, expect, it } from "bun:test";
import { getTypeMatchupsForGen, getTypesForGenList } from "../../src/data/constants.js";
import { calculateTypeMultiplier, getDefenseMatchups, getOffensiveCoverage } from "../../src/utils/pokemon-math.js";

describe("Type Matchup Regression Tests (Showdown & App Core)", () => {
    describe("세대별 유효 타입 목록 (getTypesForGenList)", () => {
        it("1세대는 악/강철/페어리를 제외한 15타입을 반환한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen1/typechart.ts: dark/steel Future, docs/pokemon-showdown-master/data/mods/gen5/typechart.ts: fairy Future)에서 읽음
            const types = getTypesForGenList(1);
            expect(types).toHaveLength(15);
            expect(types).not.toContain("dark");
            expect(types).not.toContain("steel");
            expect(types).not.toContain("fairy");
        });

        it("2세대와 5세대는 페어리를 제외한 17타입을 반환한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen5/typechart.ts: fairy isNonstandard 'Future')에서 읽음
            const gen2Types = getTypesForGenList(2);
            const gen5Types = getTypesForGenList(5);
            expect(gen2Types).toHaveLength(17);
            expect(gen5Types).toHaveLength(17);
            expect(gen2Types).toContain("dark");
            expect(gen2Types).toContain("steel");
            expect(gen2Types).not.toContain("fairy");
            expect(gen5Types).not.toContain("fairy");
        });

        it("6세대, 9세대는 18타입을 반환한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/typechart.ts, docs/pokemon-showdown-master/data/mods/gen6/typechart.ts)에서 읽음 (stellar 제외 18타입은 코드에서 읽음: src/data/constants.ts)
            expect(getTypesForGenList(6)).toHaveLength(18);
            expect(getTypesForGenList(9)).toHaveLength(18);
            expect(getTypesForGenList(6)).toContain("fairy");
            expect(getTypesForGenList(9)).toContain("fairy");
        });

        it("champions 세대는 18타입을 반환한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/champions/scripts.ts: gen: 9, typechart.ts 없음) 및 코드에서 읽음(src/data/constants.ts: champions -> 9)
            const types = getTypesForGenList("champions");
            expect(types).toHaveLength(18);
            expect(types).toContain("fairy");
        });
    });

    describe("세대 경계 상성 변화 (calculateTypeMultiplier + getTypeMatchupsForGen)", () => {
        it("1→2세대 경계: 고스트→에스퍼, 독↔벌레, 얼음→불꽃 상성 변화를 반영한다", () => {
            const gen1 = getTypeMatchupsForGen(1);
            const gen2 = getTypeMatchupsForGen(2);

            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen1/typechart.ts)에서 읽음
            expect(calculateTypeMultiplier("ghost", ["psychic"], gen1)).toBe(0);
            expect(calculateTypeMultiplier("poison", ["bug"], gen1)).toBe(2);
            expect(calculateTypeMultiplier("bug", ["poison"], gen1)).toBe(2);
            expect(calculateTypeMultiplier("ice", ["fire"], gen1)).toBe(1);

            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen2/typechart.ts, docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            expect(calculateTypeMultiplier("ghost", ["psychic"], gen2)).toBe(2);
            expect(calculateTypeMultiplier("poison", ["bug"], gen2)).toBe(1);
            expect(calculateTypeMultiplier("bug", ["poison"], gen2)).toBe(0.5);
            expect(calculateTypeMultiplier("ice", ["fire"], gen2)).toBe(0.5);
        });

        it("2~5세대 구간(2세대·5세대 모두) 및 5→6세대 경계: 고스트/악→강철 반감과 6세대 등배 전환", () => {
            const gen2 = getTypeMatchupsForGen(2);
            const gen5 = getTypeMatchupsForGen(5);
            const gen6 = getTypeMatchupsForGen(6);
            const gen9 = getTypeMatchupsForGen(9);

            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen2/typechart.ts, docs/pokemon-showdown-master/data/mods/gen5/typechart.ts)에서 읽음
            expect(calculateTypeMultiplier("ghost", ["steel"], gen2)).toBe(0.5);
            expect(calculateTypeMultiplier("dark", ["steel"], gen2)).toBe(0.5);
            expect(calculateTypeMultiplier("ghost", ["steel"], gen5)).toBe(0.5);
            expect(calculateTypeMultiplier("dark", ["steel"], gen5)).toBe(0.5);

            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen6/typechart.ts, docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            expect(calculateTypeMultiplier("ghost", ["steel"], gen6)).toBe(1);
            expect(calculateTypeMultiplier("dark", ["steel"], gen6)).toBe(1);
            expect(calculateTypeMultiplier("ghost", ["steel"], gen9)).toBe(1);
            expect(calculateTypeMultiplier("dark", ["steel"], gen9)).toBe(1);
        });

        it("6세대 이후 페어리 상성 (드래곤 무효, 독/강철 2배, 격투/벌레/악 0.5배)", () => {
            const gen6 = getTypeMatchupsForGen(6);
            const gen9 = getTypeMatchupsForGen(9);
            const champions = getTypeMatchupsForGen("champions");

            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            for (const chart of [gen6, gen9, champions]) {
                expect(calculateTypeMultiplier("dragon", ["fairy"], chart)).toBe(0);
                expect(calculateTypeMultiplier("poison", ["fairy"], chart)).toBe(2);
                expect(calculateTypeMultiplier("steel", ["fairy"], chart)).toBe(2);
                expect(calculateTypeMultiplier("fighting", ["fairy"], chart)).toBe(0.5);
                expect(calculateTypeMultiplier("bug", ["fairy"], chart)).toBe(0.5);
                expect(calculateTypeMultiplier("dark", ["fairy"], chart)).toBe(0.5);
            }
        });
    });

    describe("단일·이중 타입 배율 (4배, 2배, 1배, 0.5배, 0.25배, 0배 무효)", () => {
        const gen9 = getTypeMatchupsForGen(9);

        it("단일 타입 배율을 정확히 계산한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            expect(calculateTypeMultiplier("fire", ["grass"], gen9)).toBe(2);
            expect(calculateTypeMultiplier("fire", ["water"], gen9)).toBe(0.5);
            expect(calculateTypeMultiplier("fire", ["normal"], gen9)).toBe(1);
            expect(calculateTypeMultiplier("normal", ["ghost"], gen9)).toBe(0);
            expect(calculateTypeMultiplier("electric", ["ground"], gen9)).toBe(0);
            expect(calculateTypeMultiplier("ground", ["flying"], gen9)).toBe(0);
        });

        it("이중 타입의 4배, 0.25배, 1배 상쇄, 무효(0배)를 정확히 계산한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            // 4배 (2 * 2)
            expect(calculateTypeMultiplier("grass", ["water", "ground"], gen9)).toBe(4);
            expect(calculateTypeMultiplier("ice", ["dragon", "ground"], gen9)).toBe(4);
            // 0.25배 (0.5 * 0.5)
            expect(calculateTypeMultiplier("grass", ["fire", "flying"], gen9)).toBe(0.25);
            expect(calculateTypeMultiplier("fighting", ["bug", "fairy"], gen9)).toBe(0.25);
            // 1배 상쇄 (2 * 0.5)
            expect(calculateTypeMultiplier("rock", ["water", "flying"], gen9)).toBe(2);
            expect(calculateTypeMultiplier("fire", ["grass", "water"], gen9)).toBe(1);
            // 무효 포함 (2 * 0 = 0)
            expect(calculateTypeMultiplier("electric", ["water", "ground"], gen9)).toBe(0);
            expect(calculateTypeMultiplier("fighting", ["normal", "ghost"], gen9)).toBe(0);
        });
    });

    describe("방어 상성 분석 (getDefenseMatchups)", () => {
        it("9세대 물/땅 이중 타입의 방어 상성을 배율별로 정확히 분류한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            const gen9 = getTypeMatchupsForGen(9);
            const types9 = getTypesForGenList(9);
            const def = getDefenseMatchups(["water", "ground"], gen9, types9);

            expect(def[4]).toEqual(["grass"]);
            expect(def[2] ?? []).toEqual([]);
            expect(def[0.5]?.sort()).toEqual(["fire", "poison", "rock", "steel"].sort());
            expect(def[0.25] ?? []).toEqual([]);
            expect(def[0]).toEqual(["electric"]);
            expect(def[1]).toHaveLength(12); // 18 - (1 + 4 + 1) = 12
        });

        it("5세대 vs 6세대 강철/에스퍼(예: 메타그로스) 방어 상성 차이를 반영한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen5/typechart.ts, docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            const gen5 = getTypeMatchupsForGen(5);
            const types5 = getTypesForGenList(5);
            const def5 = getDefenseMatchups(["steel", "psychic"], gen5, types5);

            // 5세대: 고스트·악이 강철에 0.5배 * 에스퍼에 2배 = 1배
            expect(def5[2]?.sort()).toEqual(["fire", "ground"].sort());
            expect(def5[0]).toEqual(["poison"]);

            const gen6 = getTypeMatchupsForGen(6);
            const types6 = getTypesForGenList(6);
            const def6 = getDefenseMatchups(["steel", "psychic"], gen6, types6);

            // 6세대: 고스트·악이 강철에 1배 * 에스퍼에 2배 = 2배
            expect(def6[2]?.sort()).toEqual(["dark", "fire", "ghost", "ground"].sort());
            expect(def6[0]).toEqual(["poison"]);
        });

        it("1세대 독/풀(예: 이상해꽃) 방어 상성은 벌레 4배를 포함한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen1/typechart.ts)에서 읽음
            const gen1 = getTypeMatchupsForGen(1);
            const types1 = getTypesForGenList(1);
            const def1 = getDefenseMatchups(["grass", "poison"], gen1, types1);

            // 1세대: 벌레 -> 풀 2배 * 벌레 -> 독 2배 = 4배
            expect(def1[4]).toEqual(["bug"]);
            expect(def1[2]?.sort()).toEqual(["fire", "flying", "ice", "psychic"].sort());
            expect(def1[0.25]).toEqual(["grass"]);
        });
    });

    describe("공격 범위 분석 (getOffensiveCoverage)", () => {
        it("9세대 얼음/땅 조합의 공격 범위를 최대 배율 기준으로 분류한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            const gen9 = getTypeMatchupsForGen(9);
            const types9 = getTypesForGenList(9);
            const off = getOffensiveCoverage(["ice", "ground"], gen9, types9);

            // 얼음 2배: 풀, 땅, 비행, 드래곤 / 땅 2배: 불꽃, 전기, 독, 바위, 강철 -> 합집합 9개
            expect(off[2]?.sort()).toEqual(
                ["dragon", "electric", "fire", "flying", "grass", "ground", "poison", "rock", "steel"].sort(),
            );
            // 둘 다 0.5배 이하인 타입: 물(얼음 0.5, 땅 1 -> max 1), 벌레(얼음 1, 땅 0.5 -> max 1)
            expect(off[0.5] ?? []).toEqual([]);
            expect(off[0] ?? []).toEqual([]);
            expect(off[1]).toHaveLength(9);
        });

        it("9세대 노말 단일 타입의 공격 범위는 2배 0개, 0.5배 2개(바위·강철), 0배 1개(고스트)다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/typechart.ts)에서 읽음
            const gen9 = getTypeMatchupsForGen(9);
            const types9 = getTypesForGenList(9);
            const off = getOffensiveCoverage(["normal"], gen9, types9);

            expect(off[2] ?? []).toEqual([]);
            expect(off[0.5]?.sort()).toEqual(["rock", "steel"].sort());
            expect(off[0]).toEqual(["ghost"]);
            expect(off[1]).toHaveLength(15);
        });

        it("1세대 고스트 단일 타입의 공격 범위는 에스퍼를 0배로 분류한다", () => {
            // 근거: Showdown 파일(docs/pokemon-showdown-master/data/mods/gen1/typechart.ts)에서 읽음
            const gen1 = getTypeMatchupsForGen(1);
            const types1 = getTypesForGenList(1);
            const off = getOffensiveCoverage(["ghost"], gen1, types1);

            expect(off[2]).toEqual(["ghost"]);
            expect(off[0]?.sort()).toEqual(["normal", "psychic"].sort());
        });
    });
});
