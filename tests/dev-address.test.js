import { expect, test } from 'bun:test'
import { servedAt } from '../scripts/address.js'

const site = (Proxy) => ({ Handlers: { '/': { Proxy } } })

test('links use the https address that serves the dev server, and no other site', () => {
	const other = { 'box.example.ts.net:443': site('http://127.0.0.1:3001') }
	expect(servedAt({ Web: { ...other, 'box.example.ts.net:8443': site('http://127.0.0.1:5173') } })).toBe('https://box.example.ts.net:8443')
	expect(servedAt({ Web: { 'box.example.ts.net:443': site('http://localhost:5173') } })).toBe('https://box.example.ts.net')
	expect(servedAt({ Web: other })).toBeNull()
	expect(servedAt({})).toBeNull()
})
