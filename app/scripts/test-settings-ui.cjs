const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict');
function load(file,deps={}){
 const exports={};const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 vm.runInNewContext(code,{exports,require:n=>{const __f=require('./display-fixtures.cjs').displayFixture(n,typeof deps!=='undefined'?deps:{});if(__f)return __f;if(n.endsWith('/components/Toast'))return {showToast:()=>{}};if(n in deps)return deps[n];throw Error('Missing fixture '+n)}});return exports;
}
const labels=load('src/i18n/financeLabels.ts');
const lang={l:(en)=>en,isBengali:false,formatMoney:String,formatNum:String,defaultMonthlyDeposit:2000,gracePeriodDays:5,lateFeeAmount:100};
const native={View:'View',Text:'Text',Modal:'Modal',KeyboardAvoidingView:'Keyboard',ScrollView:'Scroll',TouchableOpacity:'Touch',Switch:'Switch',StatusBar:'Status',Platform:{OS:'android'},StyleSheet:{create:s=>s},Alert:{alert:()=>{}}};
const theme={'../theme/colors':{colors:{avatarPastels:[{bg:'',text:''}]}},'../theme/typography':{typography:{fontFamily:{},size:{},lineHeight:{}}}};
function hooks(){let i=0;const values=[];return {React:{createElement:(type,props,...children)=>({type,props:{...props,children}}),useState:initial=>{const at=i++;if(!(at in values))values[at]=initial;return [values[at],v=>{values[at]=v}]}},reset:()=>{i=0}};}
function nodes(t){return t&&typeof t==='object'?[t,...(t.props?.children||[]).flat(Infinity).flatMap(nodes)]:[];}
function texts(t){return typeof t==='string'?t:(t?.props?.children||[]).flat(Infinity).map(texts).join(' ');}
async function main(){
 // Voluntary deposits have no fixed-saving amount or late-fee editor.
 const sh=hooks(),routes=[],saved=[],locals=[];let reject=false,settingsRole='admin';
 const state={somitiInfo:{graceDays:9,lateFee:75.5,defaultMonthly:3500},approvals:[],investmentProposals:[],withdrawalRequests:[],updateSomitiInfo:async p=>{if(reject)throw Error('server denied');saved.push(p)}};
 const store=f=>f?f(state):state;
 const useLang=()=>({...lang,setGracePeriodDays:v=>locals.push(v),setLateFeeAmount:v=>locals.push(v),setDefaultMonthlyDeposit:v=>locals.push(v)});
 const Settings=load('app/(admin)/settings.tsx',{'react':{__esModule:true,default:sh.React,...sh.React},'react-native':native,'react-native-safe-area-context':{SafeAreaView:'SafeArea'},'expo-router':{useRouter:()=>({push:p=>routes.push(p)})},'@expo/vector-icons/Ionicons':{default:'Icon'},'expo-document-picker':{getDocumentAsync:async()=>({canceled:true})},'expo-file-system/legacy':{readAsStringAsync:async()=>''},'../../src/lib/api':{importLegacyBackup:async()=>({members:0,savings:0,investments:0})},'../../src/features/auth/authStore':{useAuthStore:f=>{const a={logout:()=>{},actualRole:settingsRole};return f?f(a):a}},'../../src/components/SelectModal':{SelectModal:'Select'},'../../src/store/somitiStore':{REMOTE:true,useSomitiStore:store},'../../src/i18n/useLanguage':{useLanguage:useLang},'../../src/utils/navigation':{},'../../src/theme/colors':theme['../theme/colors'],'../../src/theme/typography':theme['../theme/typography']}).default;
 const settings=()=>{sh.reset();return Settings()};
 const resetRow=()=>nodes(settings()).find(n=>n.type==='Touch'&&texts(n).includes('Reset society data'));
 assert.equal(resetRow(),undefined);
 settingsRole='super_admin';
 resetRow().props.onPress();
 assert.equal(routes.pop(),'/(admin)/society-reset');
 settingsRole='admin';
 for(const label of ['Grace Period','Late Fee','Default Monthly Deposit'])assert.equal(nodes(settings()).some(n=>n.type==='Touch'&&texts(n).includes(label)),false,'Obsolete fixed-saving settings are hidden');
 nodes(settings()).find(n=>n.type==='Touch'&&texts(n).includes('Distribution Method')).props.onPress();assert.equal(routes.at(-1),'/(admin)/distribution');
 assert.equal(nodes(settings()).some(n=>texts(n).includes('Auto Approval')),false,'Approvals are outside the app');
 assert.ok(nodes(settings()).some(n=>n.type==='Touch'&&texts(n).includes('Year starts in')),'Fiscal year start is configurable');
 assert.ok(nodes(settings()).some(n=>n.type==='Touch'&&texts(n).includes('Data import')),'Data import is available in Settings');
 const toggle=nodes(settings()).find(n=>n.type==='Switch'&&n.props.value===true&&n.props.disabled===false);assert.ok(toggle,'Members-see-profit toggle');await toggle.props.onValueChange(false);assert.equal(saved.at(-1).memberSeesProfit,false);
 const More=load('app/(admin)/(tabs)/more.tsx',{'react':{__esModule:true,default:sh.React,...sh.React},'react-native':native,'react-native-safe-area-context':{SafeAreaView:'SafeArea'},'expo-router':{useRouter:()=>({})},'@expo/vector-icons/Ionicons':{default:'Icon'},'../../../src/features/auth/authStore':{useAuthStore:f=>{const a={currentUser:{name:'Fixture'},actualRole:'admin',logout:()=>{}};return f?f(a):a}},'../../../src/store/somitiStore':{useSomitiStore:store},'../../../src/i18n/useLanguage':{useLanguage:useLang},'../../../src/theme/colors':theme['../theme/colors'],'../../../src/theme/typography':theme['../theme/typography']}).default;
 const approvalRow=()=>nodes(More()).find(n=>n.type==='Touch'&&texts(n).includes('Older requests to close'));
 assert.equal(approvalRow(),undefined,'No approvals row once older requests are closed');state.approvals=[{id:'p1'},{id:'p2'}];assert.match(texts(approvalRow()),/2/);state.approvals=[];assert.equal(approvalRow(),undefined);
 state.withdrawalRequests=[{status:'approved'}];assert.match(texts(approvalRow()),/1/);state.withdrawalRequests=[{status:'paid'}];assert.equal(approvalRow(),undefined);
 for(const group of ['Accounts & money','Member services','Reports','Society & settings'])assert.ok(nodes(More()).some(n=>texts(n)===group||texts(n).includes(group)),group);
 for(const [bn,en] of [['অফিস ভাড়া','Office Rent'],['বিকাশ','bKash'],['কোষাধ্যক্ষের হাতে','Cash with Treasurer']]){assert.equal(labels.financeLabel(bn,false),en);assert.equal(labels.financeLabel(en,true),bn)}
 assert.equal(labels.financeNote('অফিস ভাড়া: নিজের লেখা',false),'Office Rent: নিজের লেখা');assert.equal(labels.financeLabel('সদস্যের নাম',false),'সদস্যের নাম');assert.match(labels.financeDate('2026-10-10','',false),/Oct/);assert.equal(/[০-৯]/.test(labels.financeDate('2026-10-10','',false)),false);
 console.log('PASS settings UI: obsolete fixed-saving and approval controls hidden, fiscal year and member-profit settings, four menu groups, older-request counts, finance labels/dates and custom text preservation.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
