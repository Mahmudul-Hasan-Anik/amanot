const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const code = ts.transpile(read('supabase/functions/email-backup/index.ts'), {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
const decrypt = new Function(read('scripts/recover-email.html').split('<script>')[1].split('document.querySelector')[0] + 'return decrypt')();
const a = crypto.randomUUID(), b = crypto.randomUUID();
const routes = {
  [a]: {email:'a@example.org', key:'ab'.repeat(32)},
  [b]: {email:'b@example.org', key:'cd'.repeat(32)},
};
const env = {SUPABASE_SERVICE_ROLE_KEY:'mock',BACKUP_ROUTES:JSON.stringify(routes),RESEND_API_KEY:'mock',BACKUP_FROM:'test@example.org'};
let handler, sent = [];
const mock = async (url, opts) => {
  const body = JSON.parse(opts.body);
  if (url.endsWith('/backup_destination')) return Response.json(opts.headers.Authorization === body.sid ? {actor:a,email:routes[body.sid]?.email} : {});
  if (url.endsWith('/start_backup_verification')) {
    assert.match(body.otp,/^[0-9]{6}$/);
    assert.equal(body.actor,a);
    return Response.json(true);
  }
  if (url.includes('/rpc/')) return Response.json(opts.headers.Authorization === body.expected_id ? 'ok' : 'denied');
  sent.push(body);
  return Response.json({id:'mock'});
};
new Function('require','exports','Deno','fetch',code)(require,{}, {serve:h=>handler=h,env:{get:k=>env[k]}},mock);
const backup = {app:'Amanot',version:1,members:['সদস্য'],savings:[]};
async function send(society, user=society, address=routes[society]?.email, action='send') {
  const req = new Request('https://example.org',{method:'POST',headers:{Authorization:user},body:JSON.stringify({society,backup,address,action,to:'wrong@example.org'})});
  return (await (await handler(req)).json()).status;
}
(async()=>{
  assert.equal(await send(a,b),'denied');
  assert.equal(await send(crypto.randomUUID()),'changed');
  assert.equal(await send(a,a,routes[b].email),'changed');
  assert.equal(await send(a,a,'wrong','request'),'invalid');
  assert.equal(await send(a,a,'new@example.org','request'),'accepted');
  const challenge=sent.pop();
  assert.deepEqual(challenge.to,['new@example.org']);
  assert.equal(challenge.attachments,undefined);
  assert.equal(sent.length,0);
  for (const id of [a,b]) {
    assert.equal(await send(id),'accepted');
    const message = sent.pop();
    assert.deepEqual(message.to,[routes[id].email]);
    const bytes = Buffer.from(message.attachments[0].content,'base64');
    assert.deepEqual(JSON.parse(new TextDecoder().decode(await decrypt(bytes,routes[id].key))),backup);
    await assert.rejects(decrypt(bytes,routes[id===a?b:a].key));
  }
  console.log('PASS mock email routing, tenant mismatch, missing configuration and offline recovery');
})();

