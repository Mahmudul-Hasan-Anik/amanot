import React, {useState} from 'react';
import {ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Redirect, useRouter} from 'expo-router';
import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {useLanguage} from '../../src/i18n/useLanguage';
import {useAuthStore} from '../../src/features/auth/authStore';
import {REMOTE, useSomitiStore} from '../../src/store/somitiStore';
import {supabase} from '../../src/lib/supabase';
import {colors} from '../../src/theme/colors';
import {safeBack} from '../../src/utils/navigation';

type Mode = 'financial' | 'full';

async function saveFile(doc:string, name:string) {
  if (Platform.OS==='web') {
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([doc],{type:'application/json'}));
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    return;
  }
  if (!Files.cacheDirectory || !await Sharing.isAvailableAsync()) throw Error();
  const uri=Files.cacheDirectory+name;
  try {
    await Files.writeAsStringAsync(uri,doc);
    await Sharing.shareAsync(uri,{mimeType:'application/json',dialogTitle:name});
  } finally { await Files.deleteAsync(uri,{idempotent:true}); }
}

export default function SocietyReset(){
  const router=useRouter();
  const {l}=useLanguage();
  const {actualRole,logout}=useAuthStore();
  const society=useSomitiStore(s=>s.somitiInfo.name);
  const [mode,setMode]=useState<Mode>();
  const [doc,setDoc]=useState('');
  const [verified,setVerified]=useState(false);
  const [pin,setPin]=useState('');
  const [word,setWord]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  if (!REMOTE || actualRole!=='super_admin') return <Redirect href="/(admin)/settings"/>;
  const options={
    financial:[l('Reset finances','শুধু হিসাব রিসেট'),l('Clear transactions, savings, expenses, investments, profits and cash balances. Keep members, logins and settings.','লেনদেন, সঞ্চয়, খরচ, বিনিয়োগ, মুনাফা ও নগদ-ব‌্যাংক হিসাব শূন্য হবে। সদস্য, লগইন ও সেটিংস থাকবে।')],
    full:[l('Full reset','সম্পূর্ণ রিসেট'),l('Also remove all other members and logins, notices, SMS history and custom settings. Keep the society name and your owner account.','হিসাবের সঙ্গে অন্য সব সদস্য ও তাঁদের লগইন, নোটিশ, SMS ইতিহাস এবং কাস্টম সেটিংস মুছে যাবে। সমিতির নাম ও আপনার মালিক অ্যাকাউন্ট থাকবে।')],
  };
  function choose(next?:Mode){
    setMode(next); setDoc(''); setVerified(false); setPin(''); setWord(''); setError('');
  }
  async function act(){
    if (!mode || busy) return;
    setBusy(true); setError('');
    try {
      if (!doc) {
        const {data,error}=await supabase.rpc('prepare_society_reset',{p_mode:mode});
        if(error || typeof data!=='string') throw Error();
        const file=JSON.parse(data);
        if(file.mode!==mode || file.format!=='N11-reset-v1' || file.records.somiti_settings[0]?.info?.name!==society) throw Error();
        await saveFile(data,'N11-'+mode+'-'+file.ticket+'.json');
        setDoc(data);
      } else if (!verified) {
        const pick=await Picker.getDocumentAsync({type:'application/json',multiple:false,copyToCacheDirectory:true});
        if(pick.canceled) return;
        const asset=pick.assets[0];
        let text:string;
        if(Platform.OS==='web') text=await (asset.file || await fetch(asset.uri)).text();
        else {
          try { text=await Files.readAsStringAsync(asset.uri); }
          finally { if(Files.cacheDirectory && asset.uri.startsWith(Files.cacheDirectory)) await Files.deleteAsync(asset.uri,{idempotent:true}); }
        }
        if(text!==doc) return setError(l('Select the exact file you just saved.','এইমাত্র সংরক্ষণ করা ফাইলটি বেছে নিন।'));
        setVerified(true);
      } else if (word==='RESET' && /^[0-9]{4,6}$/.test(pin)) {
        const {data,error}=await supabase.rpc('execute_society_reset',{p_mode:mode,p_backup:doc,p_pin:pin,p_confirmation:word});
        setPin('');setWord('');
        if(error) {
          if(/RESET_BACKUP_REQUIRED|RESET_DATA_CHANGED/.test(error.message)){
            choose(mode);
            return setError(l('Backup expired or records changed. Save a new backup.','সময় শেষ বা তথ্য পরিবর্তিত হয়েছে। নতুন ব্যাকআপ নিন।'));
          }
          throw Error();
        }
        if(data?.ok!==true) return setError(l('PIN or session verification failed.','পিন বা লগইন যাচাই করা যায়নি।'));
        choose(); logout(); router.replace('/(auth)/login');
      }
    } catch {
      if(verified){
        choose();
        setError(l('Result unconfirmed. Reload your data before retrying.','ফল নিশ্চিত করা যায়নি। আবার চেষ্টা করার আগে সার্ভার থেকে তথ্য রিলোড করুন।'));
      } else setError(l('Backup unavailable. Check server setup, connection and file access.','ব্যাকআপ নেওয়া যায়নি। সার্ভার, ইন্টারনেট ও ফাইলের অনুমতি যাচাই করুন।'));
    } finally {setBusy(false);}
  }
  const disabled=busy || (verified && (word!=='RESET' || !/^[0-9]{4,6}$/.test(pin)));
  return <SafeAreaView style={{flex:1,backgroundColor:colors.bg}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
      <TouchableOpacity disabled={busy} onPress={()=>mode?choose():safeBack(router,'/(admin)/settings')}>
        <Text style={s.link}>{mode?l('Cancel','বাতিল'):l('‹ Settings','‹ সেটিংস')}</Text>
      </TouchableOpacity>
      <Text style={s.heading}>{society}</Text>
      <Text style={s.body}>{l('Reset society data','সমিতির ডেটা রিসেট')}</Text>
      {!mode ? (['financial','full'] as const).map(key=>
        <TouchableOpacity key={key} style={s.card} onPress={()=>choose(key)}>
          <Text style={s.title}>{options[key][0]} ›</Text><Text style={s.body}>{options[key][1]}</Text>
        </TouchableOpacity>) :
        <View style={s.card}>
          <Text style={s.title}>{options[mode][0]}</Text><Text style={s.body}>{options[mode][1]}</Text>
          <Text style={s.body}>{l('Save the private JSON securely and select it again within 15 minutes. Server archive and audit history remain. Files and passwords are excluded. Recovery requires technical support.','গোপন JSON ফাইল নিরাপদে রেখে ১৫ মিনিটের মধ্যে আবার বেছে নিন। সার্ভারে আর্কাইভ ও অডিট থাকবে। ছবি, সংযুক্ত ফাইল ও পাসওয়ার্ড ব্যাকআপে নেই। তথ্য ফেরাতে কারিগরি সহায়তা লাগবে।')}</Text>
          {!!doc && !verified && <Text selectable style={s.link}>N11-{mode}-{JSON.parse(doc).ticket}.json</Text>}
          {verified && <>
            <Text style={s.title}>{l('File matched. This cannot be undone in the app.','ফাইল মিলেছে। অ্যাপ থেকে এই কাজ ফিরিয়ে নেওয়া যাবে না।')}</Text>
            <Text style={s.body}>{l('Enter your PIN and type RESET to confirm.','আপনার পিন দিন এবং নিশ্চিত করতে RESET লিখুন।')}</Text>
            <TextInput style={s.input} placeholder="PIN" secureTextEntry keyboardType="number-pad" maxLength={6} value={pin} editable={!busy} onChangeText={v=>setPin(v.replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-2534)))}/>
            <TextInput style={s.input} placeholder="RESET" autoCorrect={false} autoCapitalize="characters" value={word} editable={!busy} onChangeText={setWord}/>
          </>}
          <TouchableOpacity disabled={disabled} style={[s.button,{backgroundColor:verified?colors.danger:colors.primary,opacity:disabled?0.5:1}]} onPress={act}>
            {busy?<ActivityIndicator color="white"/>:<Text style={{color:'white',fontWeight:'700'}}>{!doc?l('1. Save backup','১. ব্যাকআপ সংরক্ষণ করুন'):!verified?l('2. Select saved file','২. সংরক্ষিত ফাইল বাছুন'):options[mode][0]}</Text>}
          </TouchableOpacity>
        </View>}
      {!!error && <Text accessibilityLiveRegion="polite" style={s.title}>{error}</Text>}
    </ScrollView>
  </SafeAreaView>;
}

const s=StyleSheet.create({
  page:{width:'100%',maxWidth:560,alignSelf:'center',padding:20,gap:16},
  heading:{fontSize:24,fontWeight:'700',color:colors.text},
  card:{backgroundColor:colors.surface,padding:18,gap:14,borderRadius:16},
  link:{color:colors.primary,fontWeight:'600',paddingVertical:8},
  body:{color:colors.text,fontSize:15,lineHeight:23},
  title:{fontSize:17,color:colors.danger,fontWeight:'700'},
  input:{borderWidth:1,borderColor:colors.border,padding:12,borderRadius:10,color:colors.text},
  button:{padding:15,borderRadius:12,alignItems:'center'},
});
