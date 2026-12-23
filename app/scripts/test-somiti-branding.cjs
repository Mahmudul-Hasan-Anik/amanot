const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict'),path=require('node:path');
function load(file,deps){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{exports,require:n=>{if(n in deps)return deps[n];throw Error(n)}});return exports;}
const branding=load('src/utils/somitiBranding.ts',{});
const React={createElement:(type,props,...children)=>({type,props:{...props,children}}),useState:v=>[v,()=>{}],useMemo:f=>f(),useCallback:f=>f};
const state={somitiInfo:{name:'N11 dfdf',nameEn:'Amanot Somiti'},members:[],approvals:[],investmentProposals:[],withdrawalRequests:[],projects:[],cashAccounts:[],transactions:[]};
let bengali=false;
const theme={colors:{},typography:{fontFamily:{},size:{},lineHeight:{}}};
const ledger=load('src/lib/ledger.ts',{});
const store={useSomitiStore:f=>f(state),REMOTE:false};
let query={},loader,rows=[];
const Screen=load('app/(admin)/(tabs)/index.tsx',{
 react:{__esModule:true,default:React,...React},'react-native':{Pressable:'Pressable',Image:'Image',View:'View',Text:'Text',ScrollView:'Scroll',TouchableOpacity:'Touch',StatusBar:'Status',RefreshControl:'Refresh',StyleSheet:{create:s=>s}},
 'react-native-safe-area-context':{SafeAreaView:'SafeArea'},'expo-router':{useRouter:()=>({push:()=>{}})},'@expo/vector-icons/Ionicons':{default:'Icon'},
 '../../../src/components/InvestmentApprovalQueue':{InvestmentApprovalQueue:'Investments'},'../../../src/components/WithdrawalApprovalQueue':{WithdrawalApprovalQueue:'Withdrawals'},'../../../src/components/FAB':{FAB:'FAB'},'../../../src/components/Card':{Card:'Card'},
 '../../../src/store/somitiStore':store,
 '../../../src/features/auth/authStore':{useAuthStore:f=>f({})},
 '../../../src/hooks/useRemoteQuery':{useRemoteQuery:(key,fn)=>{if(key.startsWith('dashboard-activity:')){loader=fn;return query;}return {};}},
 '../../../src/lib/api':{fetchTransactionHistory:async filter=>{
   assert.equal(filter.from,'2026-01-01');assert.equal(filter.to,'2026-02-01');
   return rows;
 }},'../../../src/i18n/useLanguage':{useLanguage:()=>({l:(en,bn)=>bengali?bn:en,formatMoney:String,formatNum:String})},
 '../../../src/lib/bengali':{BENGALI_MONTHS_FULL:Array(12).fill('Month'),toBengaliDigits:String},'../../../src/theme/colors':theme,'../../../src/theme/typography':theme,
 '../../../src/utils/somitiBranding':branding,
 '../../../src/lib/investment':{investmentSchedule:()=>[],isoToday:()=>'2026-01-01',roundMoney:n=>n},'../../../src/lib/ledger':ledger,
 '../../../src/components/EntryActions':{EntryRow:'EntryRow',EntryActions:'EntryActions'},'../../../src/components/DateField':{formatHumanDate:String},'../../../assets/logo-transparent.png':'amanot-logo',
}).default;
const nodes=t=>!t||typeof t!=='object'?[]:Array.isArray(t)?t.flatMap(nodes):[t,...nodes(t.props?.children)];
for(const language of [false,true]){
 bengali=language;const tree=nodes(Screen());
 assert.ok(tree.some(n=>n.type==='Text'&&n.props.children[0]==='N11 dfdf'),'Registered name overrides stale translation in either language');
 assert.ok(!tree.some(n=>n.props.children?.[0]==='Amanot Somiti'));
 assert.equal(tree.find(n=>n.type==='Image').props.source,'amanot-logo');
}
state.somitiInfo={name:'দ্বিতীয় সমিতি',nameEn:'Another stale name'};
assert.ok(nodes(Screen()).some(n=>n.props.children?.[0]==='দ্বিতীয় সমিতি'),'Account switch renders the new society name');
state.somitiInfo={name:'Updated society',nameEn:'Old English name'};
assert.ok(nodes(Screen()).some(n=>n.props.children?.[0]==='Updated society'),'Renaming is reflected without depending on translation');
console.log('PASS actual dashboard: brand image, canonical society name in both languages, stale translation ignored, society switch and rename reflected.');

async function checkActivity(){
 bengali=false;store.REMOTE=true;
 rows=Array.from({length:60},()=>({type:'deposit',dateISO:'2026-01-01',amount:100}));
 state.transactions=rows.slice(0,50);
 state.somitiInfo.monthlyIncome=99999;
 const texts=()=>nodes(Screen()).filter(n=>n.type==='Text').map(n=>n.props.children.join(''));
 assert.ok(texts().includes('Loading daily and monthly totals…'));
 query={data:await loader()};
 assert.ok(texts().includes('60 entries today'));
 assert.ok(texts().includes('Deposits 6000'));
 assert.ok(texts().includes('6000'));
 rows.push({type:'expense',amount:22.5,dateISO:'2026-01-01'},
   {type:'deposit',amount:9,dateISO:'2026-01-01',voided:true},
   {type:'reversal',amount:9,dateISO:'2026-01-01'},
   {type:'withdrawal',amount:100,dateISO:'2026-01-02'},
   {type:'deposit',amount:123,dateISO:'2025-12-31'});
 query={data:await loader()};
 assert.deepEqual({...query.data},{internal:0,monthIn:6000,monthOut:122.5,count:61,deposits:6000,expenses:22.5});
 assert.ok(texts().includes('5877.5'));
 rows=[{type:'transfer',memberCode:'TRF',dateISO:'2026-01-01',amount:450000},
   {type:'transfer',transferFrom:'bank',transferTo:'cash',dateISO:'2026-01-02',amount:170000}];
 query={data:await loader()};
 assert.deepEqual({...query.data},{count:1,internal:620000,deposits:0,expenses:0,monthIn:0,monthOut:0});
 assert.ok(texts().includes('Internal transfers · 620000'));
 for(const [flags,expected] of [[{investmentDisbursement:true},-10],[{investmentReversal:true},-10],[{memberCode:'INV-ADJ-IN'},10],[{memberCode:'PROFIT-PAYOUT'},-10]]){
   assert.equal(ledger.signedTransactionAmount({type:'transfer',amount:10,...flags}),expected);
 }
 rows=[];query={data:await loader()};
 assert.equal(query.data.monthIn,0);
 query={error:'offline'};assert.ok(texts().some(t=>t.includes('Tap to retry')));
 assert.ok(!texts().includes('5000'));
 store.REMOTE=false;assert.ok(texts().includes('50 entries today'));
 console.log('PASS dashboard: full month, daily summary, voids, empty month, offline and local data');
}
checkActivity().catch(e=>{console.error(e);process.exitCode=1});
