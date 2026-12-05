import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const directory = process.argv[2];
if (!directory) throw new Error('Provide a temporary runner directory');
const pair = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'}, true, ['sign','verify']);
const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey);
const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey);
await writeFile(join(directory,'tv-license-test-config.json'), JSON.stringify({
  enabled:true, apiUrl:'https://license-fixture.invalid', keys:{'ui-test':publicKey},
}));
await writeFile(join(directory,'tv-license-test-key.json'), JSON.stringify(privateKey), {mode:0o600});
