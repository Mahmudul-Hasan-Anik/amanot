import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  StyleSheet,
  StatusBar,
  Alert,
  Modal,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SelectModal } from '../../src/components/SelectModal';
import { useAuthStore } from '../../src/features/auth/authStore';
import { REMOTE } from '../../src/store/somitiStore';
import { useSomitiStore } from '../../src/store/somitiStore';
import { useLanguage } from '../../src/i18n/useLanguage';
import { safeBack } from '../../src/utils/navigation';
import { colors } from '../../src/theme/colors';

import { typography } from '../../src/theme/typography';
import { showToast } from '../../src/components/Toast';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as api from '../../src/lib/api';
import { buildSocietyBackup, exportSocietyBackupJson, exportSocietyBackupCsv } from '../../src/utils/societyBackup';

const EMAIL_BACKUP_ENABLED = false;

const FY_MONTHS: [string, string][] = [['January','জানুয়ারি'],['February','ফেব্রুয়ারি'],['March','মার্চ'],['April','এপ্রিল'],['May','মে'],['June','জুন'],['July','জুলাই'],['August','আগস্ট'],['September','সেপ্টেম্বর'],['October','অক্টোবর'],['November','নভেম্বর'],['December','ডিসেম্বর']];

export default function SettingsScreen() {
  const router = useRouter();
  const { logout } = useAuthStore();
  const { resetAllData, somitiInfo, updateSomitiInfo, members = [] } = useSomitiStore();
  const {
    language,
    useBengaliDigits,
    l,
    formatMoney,
    formatNum,
    setLanguage,
    setUseBengaliDigits,
    expenseApprovalLimit: localLimit,
    setExpenseApprovalLimit,

  } = useLanguage();

  // In live (Supabase) mode these settings belong to the somiti and are saved on the server
  const info: any = somitiInfo;
  const reservePercent = Number(info.profitReservePct ?? 0);
  const directorPercent = Number(info.profitManagementPct ?? 0);
  const memberPercent = Math.max(0, 100 - reservePercent - directorPercent);
  const pick = (key: string, local: number) =>
    REMOTE && info?.[key] !== undefined && info?.[key] !== ''
      ? Number(info[key])
      : local;
  const expenseApprovalLimit = pick('expenseApprovalLimit', localLimit);
  const saveSetting = async (key: string, value: number) => {
    try { if (REMOTE) await updateSomitiInfo({ [key]: value } as any); }
    catch(e:any){Alert.alert(l('Save failed','সংরক্ষণ ব্যর্থ'),e.message);}
  };

  const role = useAuthStore(st => st.actualRole);
  const canChangeSociety = role === 'admin' || role === 'super_admin';
  const fyStart = Math.min(12, Math.max(1, Number(info.fiscalYearStartMonth) || 7));
  const [showFyModal, setShowFyModal] = useState(false);
  const [memberSeesProfit, setMemberSeesProfit] = useState(info.memberSeesProfit !== false);
  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);

  const handleResetData = async () => {
    if (REMOTE) {
      await useSomitiStore.getState().syncFromServer();
      if(useSomitiStore.getState().syncError){Alert.alert(l('Refresh failed','আপডেট ব্যর্থ'),l('Check your connection and try again.','ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'));return;}
      showToast(l('Data reloaded from server.', 'সার্ভার থেকে তথ্য রিলোড হয়েছে।'));
      return;
    }
    Alert.alert(
      l('Reset Demo Data', 'ডেটা রিসেট নিশ্চিতকরণ'),
      l(
        'Are you sure you want to reset all data to default demo state?',
        'আপনি কি সকল তথ্য পুনরায় প্রাথমিক অবস্থায় ফিরিয়ে নিতে চান?'
      ),
      [
        { text: l('Cancel', 'বাতিল'), style: 'cancel' },
        {
          text: l('Yes, Reset', 'হ্যাঁ, রিসেট করুন'),
          style: 'destructive',
          onPress: () => {
            resetAllData();
            showToast(l('All demo data has been reset.', 'অ্যাপের সকল ডেমো তথ্য সফলভাবে রিসেট হয়েছে।'));
          },
        },
      ]
    );
  };

  const handleLogout = () => {
    Alert.alert(
      l('Logout Confirmation', 'লগআউট নিশ্চিতকরণ'),
      l('Are you sure you want to log out of N11 Business?', 'আপনি কি N11 Business অ্যাপ থেকে লগআউট করতে চান?'),
      [
        { text: l('Cancel', 'বাতিল'), style: 'cancel' },
        {
          text: l('Logout', 'লগআউট'),
          style: 'destructive',
          onPress: () => {
            logout();
            router.replace('/(auth)/login');
          },
        },
      ]
    );
  };

  const getFullState = () => (typeof useSomitiStore.getState === 'function' ? useSomitiStore.getState() : { somitiInfo, members, transactions: [], cashAccounts: [], expenses: [], projects: [] } as any);

  const [destination, setDestination] = useState('');
  const [societyId, setSocietyId] = useState('');
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState('');
  const [pending, setPending] = useState('');
  const [otp, setOtp] = useState('');
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState('');

  const manageDestination = async (action: 'load' | 'request' | 'verify') => {
    if (working || !canChangeSociety || !REMOTE) return;
    setWorking(true);
    setFeedback('');
    try {
      if (action === 'load') {
        setDestination('');
        setSocietyId('');
        setEditing(false);
        setAddress('');
        setPending('');
        setOtp('');
        const id = await api.backupSocietyId();
        const result = await api.backupDestination(id);
        setSocietyId(id);
        setDestination(result.email || '');
        setEditing(!result.email);
      } else if (action === 'request') {
        const email = address.trim();
        const status = await api.requestBackupCode(societyId, email);
        if (status !== 'accepted') throw new Error(status);
        setPending(email);
        setOtp('');
        setFeedback(l('Check your inbox. The code expires in 10 minutes.', 'ইমেইল দেখুন। কোডটি ১০ মিনিট কার্যকর থাকবে।'));
      } else {
        const result = await api.backupDestination(societyId, pending, otp);
        if (result.status !== 'ok' || !result.email) throw new Error(result.status);
        setDestination(result.email);
        setEditing(false);
        setPending('');
        setOtp('');
        setFeedback(l('Verified and saved.', 'যাচাই করে সংরক্ষণ করা হয়েছে।'));
      }
    } catch (e: any) {
      const errors: Record<string,string> = {
        busy: l('Retry after one minute.', 'এক মিনিট পর আবার চেষ্টা করুন।'),
        invalid: l('Enter a valid email address.', 'সঠিক ইমেইল লিখুন।'),
        setup: l('Email service is not configured.', 'ইমেইল সেবা চালু করা হয়নি।'),
        incorrect: l('Incorrect code.', 'কোডটি সঠিক নয়।'),
        expired: l('Request a new code.', 'নতুন কোড নিন।'),
      };
      setFeedback(errors[e.message] || l('Email settings unavailable. Try again.', 'ইমেইল সেটিংস পাওয়া যায়নি। আবার চেষ্টা করুন।'));
    } finally { setWorking(false); }
  };
  const handleEmailBackup = async () => {
    if (exportingBackup || !REMOTE || !canChangeSociety) return;
    setExportingBackup(true);
    try {
      const society = await api.backupSocietyId();
      const backup = await buildSocietyBackup(getFullState());
      if (society !== societyId || backup.somiti.name !== somitiInfo.name || society !== await api.backupSocietyId()) {
        throw new Error(l('Reopen settings.', 'সেটিংস আবার খুলুন।'));
      }
      const status = await api.emailBackup(society, destination, backup);
      if (status === 'accepted') {
        setShowBackupModal(false);
        showToast(l('Backup accepted for email delivery', 'ব্যাকআপ পাঠানোর অনুরোধ গৃহীত হয়েছে'));
        return;
      }
      const errors: Record<string, string> = {
        changed: l('Email changed. Reopen backup.', 'ইমেইল বদলেছে। ব্যাকআপ আবার খুলুন।'),
        setup: l('Backup email is not configured.', 'ব্যাকআপ ইমেইল সেট করা হয়নি।'),
        busy: l('Retry after one minute.', 'এক মিনিট পর আবার চেষ্টা করুন।'),
        large: l('Over 5 MB. Download JSON.', '৫ এমবির বেশি। JSON ডাউনলোড করুন।'),
        denied: l('Sign in as a director again.', 'পরিচালক হিসেবে আবার লগইন করুন।'),
      };
      throw new Error(errors[status] || l('Could not confirm email submission.', 'ইমেইল পাঠানো নিশ্চিত করা যায়নি।'));
    } catch (error: any) {
      Alert.alert(l('Email backup', 'ইমেইল ব্যাকআপ'), error.message);
    } finally {
      setExportingBackup(false);
    }
  };

  const handleExportJson = async () => {
    if (exportingBackup || !canChangeSociety) return;
    setExportingBackup(true);
    try {
      const res = await exportSocietyBackupJson(getFullState());
      setShowBackupModal(false);
      showToast(l(`Downloaded backup (${res.count} members)`, `ব্যাকআপ ডাউনলোড হয়েছে (${res.count} জন সদস্য)`));
    } catch (e: any) {
      Alert.alert(l('Backup failed', 'ব্যাকআপ ব্যর্থ'), e?.message || l('Could not generate backup', 'ব্যাকআপ তৈরি করা যায়নি'));
    } finally {
      setExportingBackup(false);
    }
  };

  const handleExportCsv = async () => {
    if (exportingBackup || !canChangeSociety) return;
    setExportingBackup(true);
    try {
      const res = await exportSocietyBackupCsv(getFullState());
      setShowBackupModal(false);
      showToast(l(`Downloaded data spreadsheet (${res.count} records)`, `স্প্রেডশীট ডাউনলোড হয়েছে (${res.count}টি রেকর্ড)`));
    } catch (e: any) {
      Alert.alert(l('Export failed', 'এক্সপোর্ট ব্যর্থ'), e?.message || l('Could not export spreadsheet', 'স্প্রেডশীট তৈরি করা যায়নি'));
    } finally {
      setExportingBackup(false);
    }
  };

  const handleBackupNow = () => {
    setShowBackupModal(true);
    if (EMAIL_BACKUP_ENABLED) void manageDestination('load');
  };

  const importBackup = async () => {
    if (!REMOTE || !canChangeSociety) {
      Alert.alert(l('Online owner access required', 'অনলাইন পরিচালক অ্যাক্সেস প্রয়োজন'), l('Sign in as an owner with the online database enabled to import a backup.', 'ব্যাকআপ আনতে অনলাইন ডেটাবেস চালু রেখে পরিচালক হিসেবে সাইন ইন করুন।'));
      return;
    }
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true, multiple: false });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      // Expo's native file API is unavailable in a browser.  The web picker
      // exposes the selected browser File instead.
      const text = Platform.OS === 'web'
        ? await (asset.file ? asset.file.text() : (await fetch(asset.uri)).text())
        : await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      const backup = JSON.parse(text);
      if (backup?.version !== 1 || !Array.isArray(backup.members) || !Array.isArray(backup.savings)) throw new Error(l('This is not a supported SomitiPro backup file.', 'এটি সমর্থিত SomitiPro ব্যাকআপ ফাইল নয়।'));
      const investments = Array.isArray(backup.investments) ? backup.investments.length : 0;
      Alert.alert(
        l('Import this backup?', 'এই ব্যাকআপ ইমপোর্ট করবেন?'),
        l(`It will add ${backup.members.length} members, ${backup.savings.length} savings records and ${investments} investments. This works only when the society has no existing financial data.`, `এতে ${backup.members.length} জন সদস্য, ${backup.savings.length}টি সঞ্চয় রেকর্ড ও ${investments}টি বিনিয়োগ যোগ হবে। সমিতিতে আগে কোনো আর্থিক তথ্য না থাকলেই এটি কাজ করবে।`),
        [{ text: l('Cancel', 'বাতিল'), style: 'cancel' }, { text: l('Import', 'ইমপোর্ট'), style: 'destructive', onPress: async () => {
          try {
            const result = await api.importLegacyBackup(backup);
            await useSomitiStore.getState().syncFromServer();
            showToast(l(`Imported ${result.members} members, ${result.savings} savings records and ${result.investments} investments.`, `${result.members} জন সদস্য, ${result.savings}টি সঞ্চয় রেকর্ড ও ${result.investments}টি বিনিয়োগ ইমপোর্ট হয়েছে।`));
          } catch (e: any) { Alert.alert(l('Import failed', 'ইমপোর্ট ব্যর্থ'), e?.message || l('The backup was not changed.', 'ব্যাকআপের কোনো তথ্য পরিবর্তন করা হয়নি।')); }
        }}]
      );
    } catch (e: any) { Alert.alert(l('Cannot read backup', 'ব্যাকআপ পড়া যাচ্ছে না'), e?.message || l('Choose a valid JSON backup file.', 'সঠিক JSON ব্যাকআপ ফাইল বেছে নিন।')); }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg} />

      {/* Screen Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => safeBack(router, '/(admin)/(tabs)/more')}
          style={styles.backBtn}
          activeOpacity={0.7}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{l('Settings', 'সেটিংস')}</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Section 2: লাভ-ক্ষতি বণ্টন (Profit-Loss Distribution) */}
        <Text style={styles.sectionTitle}>
          {l('Profit-Loss Distribution', 'লাভ-ক্ষতি বণ্টন')}
        </Text>
        <View style={styles.card}>
          {/* Row 2: Distribution Method */}
          <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={() => router.push('/(admin)/distribution')}>
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>{l('Distribution Method', 'বণ্টন পদ্ধতি')}</Text>
              <Text style={styles.rowSub}>{l('View the rule and annual preview', 'নিয়ম ও বার্ষিক হিসাব দেখুন')}</Text>
            </View>
            <View style={styles.rowRight}>
              <Text style={styles.valText}>
                {l('Proportional to Deposit', 'মোট জমার অনুপাতে')}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>

          <View style={styles.divider} />

          {([
            ['reserve', l('Reserve Fund', 'রিজার্ভ ফান্ড'), reservePercent],
            ['management', l('Director Share', 'পরিচালক অংশ'), directorPercent],
          ] as const).map(([key, label, percent]) => (
            <React.Fragment key={key}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} style={styles.row} onPress={() => router.push('/(admin)/distribution')} activeOpacity={0.7}>
                <View style={styles.rowLeft}>
                  <Text style={styles.rowTitle}>{label}</Text>
                  <Text style={styles.rowSub}>{l('Edit on the annual distribution page', 'বার্ষিক বণ্টনের পৃষ্ঠায় পরিবর্তন করুন')}</Text>
                </View>
                <View style={styles.rowRight}>
                  <Text style={styles.valText}>{formatNum(percent)}%</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                </View>
              </TouchableOpacity>
              <View style={styles.divider} />
            </React.Fragment>
          ))}
          <View style={styles.row}>
            <Text style={styles.rowTitle}>{l('Members share', 'সদস্যদের অংশ')}</Text>
            <Text style={styles.valText}>{formatNum(memberPercent)}%</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <Text style={styles.rowTitle}>{l('In Case of Loss', 'ক্ষতি হলে')}</Text>
            <Text style={styles.valText}>{l('No profit distribution', 'লাভ বণ্টন হবে না')}</Text>
          </View>
        </View>

        {/* Notice Info Box */}
        <View style={styles.noticeBox}>
          <Ionicons
            name="information-circle-outline"
            size={18}
            color={colors.textSecondary}
            style={styles.noticeIcon}
          />
          <Text style={styles.noticeText}>
            {l(
              'Use 0% for a share that does not apply. Changing defaults does not change an approved distribution.',
              'কোনো অংশ না থাকলে ০% রাখুন। নিয়ম বদলালে আগের অনুমোদিত বণ্টন পরিবর্তন হবে না।'
            )}
          </Text>
        </View>

        {/* Year and member view. Approvals happen in the meeting, outside the app. */}
        <Text style={styles.sectionTitle}>{l('Year & members', 'হিসাব বছর ও সদস্য')}</Text>
        <View style={styles.card}>
          <TouchableOpacity style={styles.row} activeOpacity={0.7} disabled={!canChangeSociety} onPress={() => setShowFyModal(true)}>
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>{l('Year starts in', 'হিসাব বছর শুরু')}</Text>
              <Text style={styles.rowSub}>{l(`Closes at the end of ${FY_MONTHS[(fyStart + 10) % 12][0]}`, `${FY_MONTHS[(fyStart + 10) % 12][1]} মাসের শেষে বছর বন্ধ`)}</Text>
            </View>
            <View style={styles.rowRight}>
              <Text style={styles.valText}>{l(FY_MONTHS[fyStart - 1][0], FY_MONTHS[fyStart - 1][1])}</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>{l('Members see their profit', 'সদস্যরা মুনাফা দেখবেন')}</Text>
              <Text style={styles.rowSub}>{l('Off: the member app shows deposits and withdrawals only', 'বন্ধ থাকলে সদস্যের অ্যাপে শুধু জমা ও উত্তোলন দেখাবে')}</Text>
            </View>
            <Switch
              value={memberSeesProfit}
              disabled={!canChangeSociety}
              onValueChange={async (val) => { try { await updateSomitiInfo({ memberSeesProfit: val } as any); setMemberSeesProfit(val); } catch (e: any) { Alert.alert(l('Save failed', 'সংরক্ষণ ব্যর্থ'), e.message); } }}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
        </View>
        <View style={styles.noticeBox}>
          <Ionicons name="information-circle-outline" size={18} color={colors.textSecondary} style={styles.noticeIcon} />
          <Text style={styles.noticeText}>{l('Approvals happen in the society meeting. Every entry in the app takes effect straight away; mistakes are cancelled or edited, and kept in the audit log.', 'অনুমোদন সমিতির মিটিংয়ে হয়। অ্যাপের প্রতিটা এন্ট্রি সাথে সাথে কার্যকর; ভুল হলে বাতিল বা এডিট করা যায়, সব অডিট লগে থাকে।')}</Text>
        </View>
        <SelectModal visible={showFyModal} title={l('Year starts in', 'হিসাব বছর শুরু')} value={String(fyStart)} options={FY_MONTHS.map((m, i) => ({ value: String(i + 1), label: l(m[0], m[1]) }))}
          onClose={() => setShowFyModal(false)} onSelect={async (v) => { try { await updateSomitiInfo({ fiscalYearStartMonth: Number(v) } as any); } catch (e: any) { Alert.alert(l('Save failed', 'সংরক্ষণ ব্যর্থ'), e.message); } }} />

        {/* Section 5: অ্যাপ (App Settings) - Page 22 */}
        <Text style={styles.sectionTitle}>{l('App', 'অ্যাপ')}</Text>
        <View style={styles.card}>
          {/* Row 1: Language Switcher */}
          <TouchableOpacity
            style={styles.row}
            activeOpacity={0.7}
            onPress={() => setShowLanguageModal(true)}
          >
            <Text style={styles.rowTitle}>{l('Language', 'ভাষা')}</Text>
            <View style={styles.rowRight}>
              <Text style={[styles.valText, { color: colors.primary, fontFamily: typography.fontFamily.bold }]}>
                {language === 'bn' ? 'বাংলা' : 'English'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>

          <View style={styles.divider} />

          {/* Row 2: Bengali Digits */}
          <View style={styles.row}>
            <Text style={styles.rowTitle}>{l('Bengali Digits', 'বাংলা সংখ্যা')}</Text>
            <Switch
              value={useBengaliDigits}
              onValueChange={setUseBengaliDigits}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={styles.divider} />

          {canChangeSociety && <>
          <TouchableOpacity
            style={styles.row}
            activeOpacity={0.7}
            onPress={handleBackupNow}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>{l('Backup', 'ব্যাকআপ')}</Text>
              <Text style={styles.rowSub}>
                {l('Download backup (JSON / CSV)', 'ব্যাকআপ ডাউনলোড করুন (JSON / CSV)')}
              </Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="cloud-download-outline" size={20} color={colors.primary} />
            </View>
          </TouchableOpacity>
          <View style={styles.divider} />
          {REMOTE && role === 'super_admin' && <>
            <TouchableOpacity style={styles.row} onPress={()=>router.push('/(admin)/society-reset')}>
              <View style={styles.rowLeft}>
                <Text style={[styles.rowTitle,{color:colors.danger}]}>{l('Reset society data','সমিতির ডেটা রিসেট')}</Text>
                <Text style={styles.rowSub}>{l('Financial or full reset · Backup required','শুধু হিসাব বা সম্পূর্ণ রিসেট · ব্যাকআপ আবশ্যক')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.danger} />
            </TouchableOpacity>
            <View style={styles.divider} />
          </>}
          </>}
          <TouchableOpacity style={styles.row} activeOpacity={0.7} disabled={!canChangeSociety} onPress={importBackup}>
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>{l('Data import', 'ডেটা ইমপোর্ট')}</Text>
              <Text style={styles.rowSub}>{l('Add members, savings and investments to a new society', 'নতুন সমিতিতে সদস্য, সঞ্চয় ও বিনিয়োগ আনুন')}</Text>
            </View>
            <Ionicons name="cloud-upload-outline" size={20} color={canChangeSociety ? colors.primary : colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Section 6: সিস্টেম ও সেশন (System & Session) */}
        <Text style={styles.sectionTitle}>{l('System & Session', 'সিস্টেম ও সেশন')}</Text>
        <View style={styles.card}>
          <TouchableOpacity
            style={styles.row}
            onPress={handleResetData}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={[styles.rowTitle, { color: colors.warning }]}>
                {REMOTE
                  ? l('Reload data from server', 'সার্ভার থেকে তথ্য রিলোড করুন')
                  : l('Reset Demo Data', 'ডেমো ডেটা রিসেট করুন')}
              </Text>
              <Text style={styles.rowSub}>
                {REMOTE
                  ? l('Fetch the latest saved records', 'সার্ভারে সংরক্ষিত সর্বশেষ তথ্য আনুন')
                  : l('Restore all demo records to initial state', 'নতুন করে প্রাথমিক ডেটা লোড হবে')}
              </Text>
            </View>
            <Ionicons name="refresh-outline" size={20} color={colors.warning} />
          </TouchableOpacity>

          <View style={styles.divider} />

          <TouchableOpacity
            style={styles.row}
            onPress={()=>router.push('/account-deletion')}
          >
            <Text style={styles.rowTitle}>{l('Delete account / close society','Account মুছুন / সমিতি বন্ধ করুন')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.row}
            onPress={handleLogout}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={[styles.rowTitle, { color: colors.warning }]}>
                {l('Logout', 'লগআউট')}
              </Text>
              <Text style={styles.rowSub}>
                {l('End current account session', 'বর্তমান অ্যাকাউন্ট সেশন সমাপ্ত করুন')}
              </Text>
            </View>
            <Ionicons name="log-out-outline" size={20} color={colors.warning} />
          </TouchableOpacity>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      {/* Language Picker Modal */}
      <Modal visible={showLanguageModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {l('Select Language', 'ভাষা নির্বাচন করুন')}
            </Text>
            <TouchableOpacity
              style={[styles.modalOption, language === 'bn' && styles.modalOptionActive]}
              onPress={() => {
                setLanguage('bn');
                setShowLanguageModal(false);
              }}
            >
              <Text
                style={[
                  styles.modalOptionText,
                  language === 'bn' && styles.modalOptionTextActive,
                ]}
              >
                বাংলা (Bengali)
              </Text>
              {language === 'bn' && (
                <Ionicons name="checkmark" size={18} color={colors.primary} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.modalOption, language === 'en' && styles.modalOptionActive]}
              onPress={() => {
                setLanguage('en');
                setShowLanguageModal(false);
              }}
            >
              <Text
                style={[
                  styles.modalOptionText,
                  language === 'en' && styles.modalOptionTextActive,
                ]}
              >
                English
              </Text>
              {language === 'en' && (
                <Ionicons name="checkmark" size={18} color={colors.primary} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalCancelBtn}
              onPress={() => setShowLanguageModal(false)}
            >
              <Text style={styles.modalCancelText}>{l('Cancel', 'বাতিল')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Due Date Picker Modal */}
      {/* Approval Limit Modal */}
      <Modal visible={showApprovalModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {l('Expense Approval Limit', 'ব্যয় অনুমোদনের সীমা')}
            </Text>
            {[5000, 10000, 20000, 50000, 100000].map((lim) => (
              <TouchableOpacity
                key={lim}
                style={[
                  styles.modalOption,
                  expenseApprovalLimit === lim && styles.modalOptionActive,
                ]}
                onPress={() => {
                  setExpenseApprovalLimit(lim);
                  saveSetting('expenseApprovalLimit', lim);
                  setShowApprovalModal(false);
                }}
              >
                <Text
                  style={[
                    styles.modalOptionText,
                    expenseApprovalLimit === lim && styles.modalOptionTextActive,
                  ]}
                >
                  {formatMoney(lim)}
                </Text>
                {expenseApprovalLimit === lim && (
                  <Ionicons name="checkmark" size={18} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={styles.modalCancelBtn}
              onPress={() => setShowApprovalModal(false)}
            >
              <Text style={styles.modalCancelText}>{l('Cancel', 'বাতিল')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Backup Modal */}
      <Modal visible={canChangeSociety && showBackupModal} transparent animationType="fade" onRequestClose={() => !working && !exportingBackup && setShowBackupModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxWidth: 440, maxHeight: '90%' }]}>
            <ScrollView keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="shield-checkmark" size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>{l('Society Backup', 'সমিতির ব্যাকআপ')}</Text>
                <Text style={styles.rowSub} numberOfLines={1}>{somitiInfo.name}</Text>
              </View>
            </View>

            <View style={{ backgroundColor: colors.surfaceMuted, borderRadius: 12, padding: 12, marginBottom: 16, gap: 4 }}>
              <Text style={{ fontFamily: typography.fontFamily.semiBold, fontSize: 13, color: colors.text }}>
                {l('Current Records', 'বর্তমান তথ্য সংক্ষেপ')}:
              </Text>
              <Text style={{ fontFamily: typography.fontFamily.regular, fontSize: 12, color: colors.textSecondary }}>
                • {l('Members', 'সদস্য')}: {formatNum(members.length)} {l('people', 'জন')} · {l('Fund', 'মোট তহবিল')}: {formatMoney(somitiInfo.totalFund || 0)}
              </Text>
              <Text style={{ fontFamily: typography.fontFamily.regular, fontSize: 12, color: colors.textSecondary }}>
                • {l('All savings, investments, transactions & accounts included', 'সকল সঞ্চয়, বিনিয়োগ, লেনদেন ও হিসাবের রেকর্ড অন্তর্ভুক্ত')}
              </Text>
            </View>

            {EMAIL_BACKUP_ENABLED && REMOTE && canChangeSociety && (
              <View style={{gap: 10, marginBottom: 12}}>
                <Text style={styles.rowTitle}>{l('Backup email', 'ব্যাকআপ ইমেইল')}</Text>
                {!!destination && <Text selectable style={styles.rowSub}>{destination}</Text>}
                {working && <ActivityIndicator color={colors.primary} />}
                {!!feedback && <Text accessibilityLiveRegion="polite" style={styles.rowSub}>{feedback}</Text>}
                {!working && !societyId && <TouchableOpacity onPress={()=>manageDestination('load')}>
                  <Text style={styles.modalOptionText}>{l('Retry', 'আবার চেষ্টা করুন')}</Text>
                </TouchableOpacity>}
                {!!societyId && !!destination && <TouchableOpacity disabled={working || exportingBackup} onPress={()=>{
                  setEditing(!editing); setAddress(''); setOtp(''); setPending(''); setFeedback('');
                }}>
                  <Text style={{color: colors.primary, paddingVertical: 6}}>{editing ? l('Cancel','বাতিল') : l('Change email','ইমেইল পরিবর্তন করুন')}</Text>
                </TouchableOpacity>}
                {editing && <>
                  <TextInput value={address} editable={!working} autoCapitalize="none" autoCorrect={false}
                    keyboardType="email-address" placeholder="name@example.com" maxLength={254}
                    accessibilityLabel={l('New email', 'নতুন ইমেইল')}
                    style={{borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, color: colors.text}}
                    onChangeText={v=>{setAddress(v); setPending(''); setOtp(''); setFeedback('');}} />
                  <TouchableOpacity disabled={working || !address.trim()} onPress={()=>manageDestination('request')}>
                    <Text style={{color: colors.primary, paddingVertical: 6}}>{pending ? l('Resend code','আবার কোড পাঠান') : l('Send verification code','যাচাইকরণ কোড পাঠান')}</Text>
                  </TouchableOpacity>
                  {!!pending && <>
                    <TextInput value={otp} editable={!working} keyboardType="number-pad" maxLength={6}
                      placeholder={l('6-digit code','৬ সংখ্যার কোড')} autoComplete="one-time-code"
                      style={{borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, color: colors.text}}
                      onChangeText={v=>setOtp(v.replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-2534)).replace(/\D/g,''))} />
                    <TouchableOpacity disabled={working || otp.length !== 6} onPress={()=>manageDestination('verify')}>
                      <Text style={{color: colors.primary, paddingVertical: 6}}>{l('Verify and save','যাচাই করে সংরক্ষণ করুন')}</Text>
                    </TouchableOpacity>
                  </>}
                </>}
              </View>
            )}
            {EMAIL_BACKUP_ENABLED && REMOTE && canChangeSociety && !!destination && !editing && !working && (
              <TouchableOpacity style={[styles.modalOption, { paddingVertical: 14, gap: 12 }]}
                disabled={exportingBackup || working} onPress={handleEmailBackup} accessibilityRole="button">
                <Ionicons name="mail-outline" size={24} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalOptionText}>{l('Send backup to society email', 'সমিতির ইমেইলে ব্যাকআপ পাঠান')}</Text>
                  <Text style={styles.rowSub}>{l('Encrypted JSON · Recovery key required', 'এনক্রিপ্টেড JSON · খুলতে রিকভারি কী লাগবে')}</Text>
                </View>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.modalOption, { paddingVertical: 14, gap: 12 }]}
              disabled={exportingBackup || working}
              onPress={handleExportJson}
            >
              <Ionicons name="document-text-outline" size={24} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalOptionText, { fontFamily: typography.fontFamily.semiBold }]}>
                  {l('Download Full Backup (JSON)', 'সম্পূর্ণ ব্যাকআপ (JSON) ডাউনলোড')}
                </Text>
                <Text style={[styles.rowSub, { marginTop: 2 }]}>
                  {l('Members, savings, investments, transactions and expenses', 'সদস্য, সঞ্চয়, বিনিয়োগ, লেনদেন ও খরচের তথ্য')}
                </Text>
              </View>
              <Ionicons name="download-outline" size={18} color={colors.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.modalOption, { paddingVertical: 14, gap: 12 }]}
              disabled={exportingBackup || working}
              onPress={handleExportCsv}
            >
              <Ionicons name="grid-outline" size={24} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalOptionText, { fontFamily: typography.fontFamily.semiBold }]}>
                  {l('Download Spreadsheet (CSV)', 'এক্সেল / স্প্রেডশীট (CSV) ডাউনলোড')}
                </Text>
                <Text style={[styles.rowSub, { marginTop: 2 }]}>
                  {l('Member, transaction and expense tables', 'এক্সেল বা কম্পিউটারে সহজে দেখার জন্য')}
                </Text>
              </View>
              <Ionicons name="download-outline" size={18} color={colors.textSecondary} />
            </TouchableOpacity>

            {exportingBackup && (
              <View style={{ paddingVertical: 8, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.rowSub, { marginTop: 4 }]}>{l('Preparing backup file…', 'ব্যাকআপ ফাইল প্রস্তুত হচ্ছে…')}</Text>
              </View>
            )}

            <TouchableOpacity
              style={styles.modalCancelBtn}
              disabled={exportingBackup || working}
              onPress={() => setShowBackupModal(false)}
            >
              <Text style={styles.modalCancelText}>{l('Close', 'বন্ধ করুন')}</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  backBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.xl,
    lineHeight: typography.lineHeight.xl,
    color: colors.text,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  sectionTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.text,
    marginBottom: 8,
    marginTop: 10,
    marginLeft: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  rowLeft: {
    flex: 1,
  },
  rowTitle: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.text,
  },
  rowSub: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.xs,
    lineHeight: typography.lineHeight.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  valText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.sm,
    lineHeight: typography.lineHeight.sm,
    color: colors.text,
  },
  divider: {
    height: 1,
    backgroundColor: colors.surfaceMuted,
  },
  noticeBox: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    padding: 12,
    gap: 8,
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  noticeIcon: {
    marginTop: 2,
  },
  noticeText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.text,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 20,
  },
  modalTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.lg,
    lineHeight: typography.lineHeight.lg,
    color: colors.text,
    marginBottom: 16,
    textAlign: 'center',
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: colors.surfaceMuted,
  },
  modalOptionActive: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  modalOptionText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.text,
  },
  modalOptionTextActive: {
    fontFamily: typography.fontFamily.bold,
    color: colors.primary,
  },
  modalCancelBtn: {
    marginTop: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalCancelText: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.textSecondary,
  },
  bottomSpacer: {
    height: 40,
  },
});
