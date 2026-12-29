// pnpm dev: serve jam/ on http://localhost:8000 (PORT picks another). No relay: tabs in one browser play together.
import { serve } from './lib/browser.js'

const { url } = await serve(+(process.env.PORT || 8000), '0.0.0.0')
console.log(url.replace('127.0.0.1', 'localhost'))
