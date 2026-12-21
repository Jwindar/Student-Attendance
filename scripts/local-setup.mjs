import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'

try {
  writeFileSync(new URL('../.dev.vars', import.meta.url),
    'BOOTSTRAP_SECRET=' + randomBytes(32).toString('base64url') + '\n',
    {flag:'wx',mode:0o600})
  console.log('Local setup secret created in .dev.vars. Keep this file private.')
} catch (error) {
  if(error.code!=='EEXIST') throw error
  console.log('Existing .dev.vars left unchanged.')
}
