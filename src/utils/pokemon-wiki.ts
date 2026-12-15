const WIKI_BASE_URL = "https://pokemon.fandom.com/ko/wiki/";

export type WikiCategory = "move" | "ability" | "item";

/**
 * 한국어 포켓몬 위키(Fandom)에서 문서명이 항목명과 다르거나
 * 동음이의어 구분 접미사가 필요한 경우를 위한 예외 매핑
 */
const MOVE_WIKI_OVERRIDES: Record<string, string> = {};

const ABILITY_WIKI_OVERRIDES: Record<string, string> = {};

const ITEM_WIKI_OVERRIDES: Record<string, string> = {};

const OVERRIDES_BY_CATEGORY: Record<WikiCategory, Record<string, string>> = {
    move: MOVE_WIKI_OVERRIDES,
    ability: ABILITY_WIKI_OVERRIDES,
    item: ITEM_WIKI_OVERRIDES,
};

/**
 * 한국어 위키 문서로 연결 가능한 유효한 한글 항목명인지 검사합니다.
 * 미번역 영문 식별자나 빈 문자열은 잘못된 문서 연결을 막기 위해 제외합니다.
 */
export function isValidKoreanWikiTitle(nameKo: string, nameEn?: string): boolean {
    const trimmed = nameKo.trim();
    if (!trimmed) return false;
    if (nameEn && trimmed.toLowerCase() === nameEn.trim().toLowerCase()) return false;
    return /[가-힣]/.test(trimmed);
}

/**
 * 기술·특성·아이템의 한국어 포켓몬 위키(Fandom) 직접 문서 URL을 생성합니다.
 * 연결이 불확실한 항목(미번역 등)은 null을 반환합니다.
 */
export function getPokemonWikiUrl(category: WikiCategory, nameKo: string, nameEn?: string): string | null {
    if (!isValidKoreanWikiTitle(nameKo, nameEn)) {
        return null;
    }

    const trimmed = nameKo.trim();
    const override = OVERRIDES_BY_CATEGORY[category][trimmed];
    const targetTitle = (override ?? trimmed).replace(/\s+/g, "_");

    return `${WIKI_BASE_URL}${encodeURIComponent(targetTitle)}`;
}
