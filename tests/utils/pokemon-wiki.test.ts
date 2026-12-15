import { describe, expect, test } from "bun:test";
import { getPokemonWikiUrl, isValidKoreanWikiTitle } from "../../src/utils/pokemon-wiki.js";

describe("pokemon-wiki URL builder", () => {
    test("builds direct Korean Fandom wiki URLs for moves, abilities, and items", () => {
        expect(getPokemonWikiUrl("move", "막치기", "pound")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EB%A7%89%EC%B9%98%EA%B8%B0",
        );
        expect(getPokemonWikiUrl("ability", "잔비", "drizzle")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EC%9E%94%EB%B9%84",
        );
        expect(getPokemonWikiUrl("item", "마스터볼", "master-ball")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EB%A7%88%EC%8A%A4%ED%84%B0%EB%B3%BC",
        );
    });

    test("replaces spaces with underscores and links directly for 저주, 변신, 사이코키네시스, 부유", () => {
        expect(getPokemonWikiUrl("item", "이상한 사탕", "rare-candy")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EC%9D%B4%EC%83%81%ED%95%9C_%EC%82%AC%ED%83%95",
        );
        expect(getPokemonWikiUrl("move", "저주", "curse")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EC%A0%80%EC%A3%BC",
        );
        expect(getPokemonWikiUrl("move", "변신", "transform")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EB%B3%80%EC%8B%A0",
        );
        expect(getPokemonWikiUrl("move", "사이코키네시스", "psychic")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EC%82%AC%EC%9D%B4%EC%BD%94%ED%82%A4%EB%84%A4%EC%8B%9C%EC%8A%A4",
        );
        expect(getPokemonWikiUrl("ability", "부유", "levitate")).toBe(
            "https://pokemon.fandom.com/ko/wiki/%EB%B6%80%EC%9C%A0",
        );
    });

    test("returns null for untranslated or empty titles", () => {
        expect(isValidKoreanWikiTitle("", "pound")).toBe(false);
        expect(isValidKoreanWikiTitle("data-card-01", "data-card-01")).toBe(false);
        expect(isValidKoreanWikiTitle("unknown-item")).toBe(false);
        expect(getPokemonWikiUrl("item", "data-card-01", "data-card-01")).toBeNull();
    });
});
