import { defaultKeymap, historyKeymap } from '@codemirror/commands'
import { completionKeymap } from '@codemirror/autocomplete'

export { pageKeydown } from './page-keys.js'

// Leave browser navigation, bookmarks, source and developer tools alone.
// Mod-Enter belongs to the page; Ctrl-Space belongs to its completion source.
const reserved = new Set(['Mod-Enter', 'Ctrl-Space', 'Mod-u', 'Mod-k', 'Shift-Mod-k', 'Mod-[', 'Mod-]'])
export const editorKeymap = [...completionKeymap, ...historyKeymap, ...defaultKeymap].filter((b) => !reserved.has(b.key))
