/**
 * Removes Markdown formatting (asterisks)
 * @param {string} [text] - Text from Notion
 * @returns {string} Plain text
 */
export const stripMarkdown = text =>
  (text ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1') // bold
    .replace(/\*(.+?)\*/g, '$1') // italic

/**
 * Doubles the space after "ď" and "ľ". The hook of these letters reaches into the space in the
 * Rustic font, so "Keď Boh" would look like one word and "kráľ a" like "kráľa". The added space is
 * a non-breaking one, because browsers merge ordinary spaces.
 * @param {string} text - Text shown in the Rustic font
 * @returns {string} Text for display only
 */
export const widenSpaces = text => text.replace(/[ďľ](?= )/g, '$&\u00a0')
