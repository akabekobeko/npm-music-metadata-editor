/** Maximum number of chapters a Nero `chpl` atom can carry (its entry count is one byte). */
export const MAX_NERO_CHAPTERS = 255;

/** Maximum UTF-8 byte length of a Nero `chpl` chapter title (its length prefix is one byte). */
export const MAX_NERO_TITLE_BYTES = 255;

/** Maximum number of Vorbis Comment chapters (`CHAPTER001` – `CHAPTER999`, a 3-digit index). */
export const MAX_VORBIS_COMMENT_CHAPTERS = 999;
