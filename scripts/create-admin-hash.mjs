import { randomBytes, scryptSync } from 'node:crypto'

const input = process.stdin
if (!input.isTTY || typeof input.setRawMode !== 'function') {
  console.error('Execute este comando em um terminal interativo: npm run admin:hash')
  process.exit(1)
}

let password = ''
process.stdout.write('Nova senha admin: ')
input.setRawMode(true)
input.setEncoding('utf8')
input.resume()

input.on('data', (chunk) => {
  for (const character of chunk) {
    if (character === '\u0003') {
      input.setRawMode(false)
      process.exit(130)
    }
    if (character === '\r' || character === '\n') {
      input.setRawMode(false)
      input.pause()
      process.stdout.write('\n')
      if (!password.length) {
        console.error('A senha não pode ficar vazia.')
        process.exit(1)
      }
      const salt = randomBytes(16)
      const hash = scryptSync(password, salt, 64)
      console.log(`ADMIN_PASSWORD_HASH=scrypt$${salt.toString('hex')}$${hash.toString('hex')}`)
      password = ''
      process.exit(0)
    }
    if (character === '\u007f' || character === '\b') {
      if (password.length) {
        password = password.slice(0, -1)
        process.stdout.write('\b \b')
      }
      continue
    }
    password += character
    process.stdout.write('*')
  }
})
