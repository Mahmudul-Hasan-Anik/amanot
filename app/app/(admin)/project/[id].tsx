import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Alert,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSomitiStore } from '../../../src/store/somitiStore';

import { useLanguage } from '../../../src/i18n/useLanguage';
import { safeBack } from '../../../src/utils/navigation';
import { AppModal } from '../../../src/components/AppModal';
import { ActionMenu } from '../../../src/components/ActionMenu';
import { InvestmentDocuments } from '../../../src/components/InvestmentDocuments';
import { useAuthStore } from '../../../src/features/auth/authStore';
import { toEnglishDigits } from '../../../src/lib/bengali';
import { colors } from '../../../src/theme/colors';
import { typography } from '../../../src/theme/typography';
import {useLedgerPage} from '../../../src/hooks/useLedgerPage';
import {LedgerPaging} from '../../../src/components/LedgerPaging';
import {isSupabaseConfigured} from '../../../src/lib/supabase';
import { uuid } from '../../../src/lib/api';
import InvestmentDetail from '../../../src/screens/InvestmentDetail';
import { showToast } from '../../../src/components/Toast';
import { useCashAccounts } from '../../../src/hooks/useCashAccounts';
import { NewInvestment, parseInvestmentAmount, roundMoney } from '../../../src/lib/investment';

export default function ProjectDetailScreen() {
  const router = useRouter();
  const { l, isBengali, formatMoney, formatNum } = useLanguage();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { projects, transactions, recordProjectReturn, addExpense, updateProject } = useSomitiStore();

  const allProjects = projects;
  const project = allProjects.find(
    (p) => p.id === id || p.id === `p${id}` || p.id.replace('p', '') === id
  );
  const history=useLedgerPage({projectId:project?.id},!!project&&!project.contract);

  const [showIncomeModal, setShowIncomeModal] = useState(false);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [returnAmount, setReturnAmount] = useState('');
  const [returnSource, setReturnSource] = useState<'bank' | 'cash'>('bank');
  const [returnNote, setReturnNote] = useState('');

  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseSource, setExpenseSource] = useState<'bank' | 'cash'>('bank');
  const [expenseNote, setExpenseNote] = useState('');

  const [savingReturn, setSavingReturn] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);
  const expenseOpId = React.useRef('');
  // A new request id whenever the expense details change; a retry of the same details reuses it.
  React.useEffect(() => { expenseOpId.current = ''; }, [expenseAmount, expenseNote, expenseSource]);
  const role = useAuthStore((st) => st.actualRole);
  const accounts = useCashAccounts();
  const canEditDocs = ['admin', 'super_admin', 'cashier'].includes(role || '');
  const [showMenu, setShowMenu] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [principalInput, setPrincipalInput] = useState('');
  const [previousPrincipal, setPreviousPrincipal] = useState(0);
  const [correctionMethod, setCorrectionMethod] = useState<NewInvestment['paymentMethod']>();
  const [editForm, setEditForm] = useState({ name: '', type: '', location: '', manager: '', status: 'ongoing' as 'ongoing' | 'delayed' | 'completed', startDate: '', expectedEnd: '' });
  const canCorrectPrincipal = (role === 'admin' || role === 'super_admin') && !!project && project.returnedAmount === 0 && project.status !== 'completed';
  const revisedPrincipal = parseInvestmentAmount(principalInput);
  const principalChanged = canCorrectPrincipal && revisedPrincipal !== previousPrincipal;
  const setField = (k: keyof typeof editForm, v: string) => setEditForm((f) => ({ ...f, [k]: v }));

  const openEdit = () => {
    if (!project) return;
    setPrincipalInput(String(project.investedAmount));
    setPreviousPrincipal(project.investedAmount);
    setCorrectionMethod(undefined);
    setEditForm({
      name: project.name || '',
      type: project.type || '',
      location: project.location || '',
      manager: project.manager || '',
      status: (project.status as any) || 'ongoing',
      startDate: project.startDate || '',
      expectedEnd: project.expectedEnd || '',
    });
    setShowEditModal(true);
  };

  const handleSaveEdit = async () => {
    if (!project || savingEdit) return;
    if (!editForm.name.trim()) {
      Alert.alert(l('Error', 'ত্রুটি'), l('Please enter the investment name.', 'অনুগ্রহ করে বিনিয়োগের নাম লিখুন।'));
      return;
    }
    if (principalChanged && (!Number.isFinite(revisedPrincipal) || revisedPrincipal <= 0 || !correctionMethod || editForm.status === 'completed')) {
      Alert.alert(l('Check the principal correction', 'মূলধন সংশোধন যাচাই করুন'), l('Enter a valid principal and select the cash account for the adjustment. The investment must be open.', 'সঠিক মূলধন লিখে সমন্বয়ের হিসাব বাছুন। বিনিয়োগটি চলমান থাকতে হবে।'));
      return;
    }
    setSavingEdit(true);
    try {
      await updateProject(project.id, principalChanged
        ? { ...editForm, revisedPrincipal, previousPrincipal, correctionMethod }
        : editForm);
      setShowEditModal(false);
      showToast(l('Investment details updated.', 'বিনিয়োগের বিবরণ হালনাগাদ হয়েছে।'));
    } catch (e: any) {
      Alert.alert(l('Save failed', 'সংরক্ষণ ব্যর্থ'), e?.message || String(e));
    } finally {
      setSavingEdit(false);
    }
  };

  const isProfit = project ? project.netProfit >= 0 : true;

  const handleRecordReturn = async () => {
    if (savingReturn) return;
    setSavingReturn(true);
    try {
    const cleanAmount = Number(toEnglishDigits(returnAmount).replace(/[^0-9.]/g, '')) || 0;
    if (cleanAmount <= 0) {
      Alert.alert(l('Error', 'ত্রুটি'), l('Please enter a valid amount.', 'অনুগ্রহ করে সঠিক পরিমাণ লিখুন।'));
      return;
    }
    if (!project) return;

    await recordProjectReturn({
      projectId: project.id,
      amount: cleanAmount,
      paymentSource: returnSource === 'bank' ? 'ব্যাংক হিসাব' : 'হাতে নগদ',
      note: returnNote.trim() || 'বিনিয়োগ কিস্তি / মুনাফা আদায়',
    });

    setShowIncomeModal(false);
    setReturnAmount('');
    setReturnNote('');

    showToast(`${project.name} ${l('received return of', 'থেকে')} ${formatMoney(cleanAmount)} ${l('recorded successfully!', 'টাকা আয় জমা হয়েছে!')}`);
    } catch(e:any) {Alert.alert(l('Save failed','সংরক্ষণ ব্যর্থ'),e.message);} finally { setSavingReturn(false); }
  };

  const handleRecordExpense = async () => {
    if (savingExpense) return;
    setSavingExpense(true);
    try {
    const cleanAmount = Number(toEnglishDigits(expenseAmount).replace(/[^0-9.]/g, '')) || 0;
    if (cleanAmount <= 0) {
      Alert.alert(l('Error', 'ত্রুটি'), l('Please enter a valid amount.', 'অনুগ্রহ করে সঠিক পরিমাণ লিখুন।'));
      return;
    }
    if (!project) return;

    if (!expenseOpId.current) expenseOpId.current = uuid();
    await addExpense({id:expenseOpId.current,projectId:project.id,title:project.name+': '+(expenseNote.trim()||l('Investment expense','বিনিয়োগ খরচ')),category:l('Investment expense','বিনিয়োগ খরচ'),amount:cleanAmount,paymentSource:expenseSource,voucherNo:'PRJ-EXP-'+Date.now(),note:expenseNote});
    expenseOpId.current = '';
    setShowExpenseModal(false);
    setExpenseAmount('');
    setExpenseNote('');

    showToast(`${project.name} ${l('recorded expense of', 'এর জন্য')} ${formatMoney(cleanAmount)} ${l('successfully!', 'টাকা খরচ রেকর্ড করা হয়েছে!')}`);
    } catch(e:any) {Alert.alert(l('Save failed','সংরক্ষণ ব্যর্থ'),e.message);} finally { setSavingExpense(false); }
  };

  if(project?.contract) return <InvestmentDetail project={project}/>;

  // Project ledger
  const sampleTransactions = (isSupabaseConfigured()?history.rows:transactions.filter(t=>t.memberId===project?.id || (project && t.note?.startsWith(project.name+':')))).map(t=>({id:t.id,titleBn:t.note||t.memberName,titleEn:t.note||t.memberName,metaBn:t.date,metaEn:t.date,amount:t.type==='profit'?t.amount:-t.amount,isIncome:t.type==='profit'}));

  if(!project) return <SafeAreaView style={styles.container}><View style={{padding:24}}><Text>{l('Investment not found','বিনিয়োগ পাওয়া যায়নি')}</Text><TouchableOpacity onPress={()=>safeBack(router,'/(admin)/(tabs)/projects')}><Text style={{color:colors.primary,marginTop:16}}>{l('Back to investments','বিনিয়োগ তালিকায় ফিরুন')}</Text></TouchableOpacity></View></SafeAreaView>;
  const projectTitle = project.name;

  const typeLabel =
    project.type === 'জমি'
      ? l('Land', 'জমি')
      : project.type === 'ভাড়া'
      ? l('Rent', 'ভাড়া')
      : project.type === 'কৃষি'
      ? l('Agriculture', 'কৃষি')
      : project.type === 'নির্মাণ'
      ? l('Construction', 'নির্মাণ')
      : project.type;

  // Hide empty or placeholder values ('', '.', '-', '[স্থান]') instead of printing them.
  const shown = (v?: string) => { const t = (v || '').trim(); return t && !/^[.\-–—]+$/.test(t) && !/^\[.*\]$/.test(t) ? t : ''; };
  const metaParts = [shown(project.manager) && `${l('Manager:', 'দায়িত্বে:')} ${shown(project.manager)}`, shown(project.location)].filter(Boolean);
  const dateParts = [shown(project.startDate) && `${l('Start', 'শুরু')} ${shown(project.startDate)}`, shown(project.expectedEnd) && `${l('Est. End', 'সম্ভাব্য শেষ')} ${shown(project.expectedEnd)}`].filter(Boolean);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg} />

      {/* Screen Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => safeBack(router, '/(admin)/projects')}
          style={styles.backBtn}
          activeOpacity={0.7}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{l('Investments', 'বিনিয়োগ')}</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={openEdit}
            accessibilityLabel={l('Edit investment', 'বিনিয়োগ সম্পাদনা')}
            activeOpacity={0.7}
          >
            <Ionicons name="pencil-outline" size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setShowMenu(true)}
            accessibilityLabel={l('More options', 'আরও অপশন')}
            activeOpacity={0.7}
          >
            <Ionicons name="ellipsis-vertical" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Category & Status Tags */}
        <View style={styles.tagsRow}>
          <View style={styles.tagPill}>
            <Text style={styles.tagPillText}>{typeLabel}</Text>
          </View>
          <View
            style={[
              styles.tagPill,
              project.status === 'delayed' ? styles.tagPillDelayed : styles.tagPillOngoing,
            ]}
          >
            <Text
              style={[
                styles.tagPillText,
                project.status === 'delayed' ? styles.tagPillTextDelayed : styles.tagPillTextOngoing,
              ]}
            >
              {project.status === 'delayed'
                ? l('Delayed', 'বিলম্বিত')
                : project.status === 'completed'
                ? l('Completed', 'সমাপ্ত')
                : l('Ongoing', 'চলমান')}
            </Text>
          </View>
        </View>

        {/* Project Title and Meta */}
        <Text style={styles.projectMainTitle}>{projectTitle}</Text>
        {metaParts.length ? <Text style={styles.projectMetaLine}>{metaParts.join(' · ')}</Text> : null}
        {dateParts.length ? <Text style={styles.projectMetaLine}>{dateParts.join(' · ')}</Text> : null}

        {/* 2x2 Metric Cards Grid */}
        <View style={styles.gridContainer}>
          <View style={styles.gridRow}>
            <View style={styles.metricCard}>
              <Text style={styles.metricCardLabel}>{l('Total Investment', 'মোট বিনিয়োগ')}</Text>
              <Text style={styles.metricCardVal}>{formatMoney(project.investedAmount)}</Text>
            </View>
            <View style={styles.metricCard}>
              <Text style={styles.metricCardLabel}>{l('Total Return', 'মোট ফেরত')}</Text>
              <Text style={styles.metricCardVal}>{formatMoney(project.returnedAmount)}</Text>
            </View>
          </View>

          <View style={styles.gridRow}>
            <View style={styles.metricCard}>
              <Text style={styles.metricCardLabel}>{l('Net Profit', 'নিট লাভ')}</Text>
              <Text
                style={[
                  styles.metricCardVal,
                  isProfit ? styles.profitColor : styles.lossColor,
                ]}
              >
                {isProfit ? `+${formatMoney(project.netProfit)}` : `−${formatMoney(Math.abs(project.netProfit))}`}
              </Text>
            </View>
            <View style={styles.metricCard}>
              <Text style={styles.metricCardLabel}>{l('ROI', 'ROI')}</Text>
              <Text
                style={[
                  styles.metricCardVal,
                  isProfit ? styles.profitColor : styles.lossColor,
                ]}
              >
                {formatNum(project.roiPct)}%
              </Text>
            </View>
          </View>
        </View>

        {/* Capital Recovery Progress Card */}
        <View style={styles.recoveryCard}>
          <View style={styles.recoveryHeader}>
            <Text style={styles.recoveryTitle}>{l('Capital Recovery', 'মূলধন ফেরত')}</Text>
            <Text style={styles.recoveryPct}>{formatNum(project.recoveryPct)}%</Text>
          </View>

          <View style={styles.recoveryTrack}>
            <View style={[styles.recoveryFill, { width: `${project.recoveryPct}%` }]} />
          </View>

          <Text style={styles.recoverySub}>
            {l('Remaining in investment:', 'বিনিয়োগে এখনো আছে')} {formatMoney(project.remainingAmount)}
          </Text>
        </View>

        {/* Transactions Section */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>{l('Transactions', 'লেনদেন')}</Text>
          <TouchableOpacity
            onPress={() => router.push(`/(admin)/ledger?projectId=${project!.id}` as any)}
            activeOpacity={0.7}
          >
            <Text style={styles.seeAllLink}>{l('See All', 'সব দেখুন')}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.transactionsCard}>
          {!sampleTransactions.length && !history.loading ? <Text style={[styles.txnMeta, { textAlign: 'center', paddingVertical: 14 }]}>{l('No transactions yet', 'এখনো কোনো লেনদেন নেই')}</Text> : null}
          {sampleTransactions.map((txn, idx) => (
            <React.Fragment key={txn.id}>
              {idx > 0 && <View style={styles.txnDivider} />}
              <View style={styles.txnRow}>
                <View
                  style={[
                    styles.txnIconCircle,
                    txn.isIncome ? styles.txnIconIncome : styles.txnIconExpense,
                  ]}
                >
                  <Ionicons
                    name={txn.isIncome ? 'arrow-down' : 'arrow-up'}
                    size={16}
                    color={txn.isIncome ? colors.primary : colors.text}
                  />
                </View>
                <View style={styles.txnDetails}>
                  <Text style={styles.txnTitle}>{isBengali ? txn.titleBn : txn.titleEn}</Text>
                  <Text style={styles.txnMeta}>{isBengali ? txn.metaBn : txn.metaEn}</Text>
                </View>
                <Text
                  style={[
                    styles.txnAmount,
                    txn.isIncome ? styles.profitColor : styles.normalAmountColor,
                  ]}
                >
                  {txn.isIncome ? `+${formatMoney(txn.amount)}` : `−${formatMoney(Math.abs(txn.amount))}`}
                </Text>
              </View>
            </React.Fragment>
          ))}
          <LedgerPaging {...history}/>
        </View>


        <InvestmentDocuments projectId={project.id} canEdit={canEditDocs} />

        <View style={styles.scrollSpacer} />
      </ScrollView>

      {/* Bottom Fixed Dual Action Buttons */}
      {role !== 'committee_viewer' && <View style={styles.bottomBar}>
        <TouchableOpacity
          style={styles.expenseBtn}
          onPress={() => setShowExpenseModal(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-up-outline" size={18} color={colors.text} />
          <Text style={styles.expenseBtnText}>{l('Record Expense', 'খরচ লিখুন')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.incomeBtn}
          onPress={() => setShowIncomeModal(true)}
          activeOpacity={0.85}
        >
          <Ionicons name="arrow-down-outline" size={18} color={colors.surface} />
          <Text style={styles.incomeBtnText}>{l('Record Income/Return', 'আয়/ফেরত লিখুন')}</Text>
        </TouchableOpacity>
      </View>}

      {/* Record Return / Income Modal */}
      <AppModal
        visible={showIncomeModal}
        onClose={() => setShowIncomeModal(false)}
        title={l('Record Investment Income / Return', 'বিনিয়োগ আয় / ফেরত লিখুন')}
      >
        <View style={styles.modalContent}>
          <Text style={styles.modalProjectName}>{projectTitle}</Text>
          <Text style={styles.modalProjectSub}>
            {l('Current Return:', 'বর্তমান ফেরত:')} {formatMoney(project?.returnedAmount || 0)} ({formatNum(project?.recoveryPct || 0)}%)
          </Text>

          <Text style={styles.inputTitle}>{l('Income Amount (৳)', 'প্রাপ্ত আয়ের পরিমাণ (৳)')}</Text>
          <View style={styles.amountInputRow}>
            <Text style={styles.currencySign}>৳</Text>
            <TextInput
              style={styles.modalAmountInput}
              value={returnAmount}
              onChangeText={setReturnAmount}
              placeholder={l('50,000', '৫০,০০০')}
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              autoFocus
            />
          </View>

          <Text style={styles.inputTitle}>{l('Payment Received In', 'যে হিসাবে জমা হয়েছে')}</Text>
          <View style={styles.sourceToggleRow}>
            <TouchableOpacity
              style={[styles.sourceToggleBtn, returnSource === 'bank' && styles.sourceToggleBtnActive]}
              onPress={() => setReturnSource('bank')}
            >
              <Text style={styles.sourceToggleText}>{l('Bank Account', 'ব্যাংক হিসাব')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sourceToggleBtn, returnSource === 'cash' && styles.sourceToggleBtnActive]}
              onPress={() => setReturnSource('cash')}
            >
              <Text style={styles.sourceToggleText}>{l('Cash in Hand', 'হাতে নগদ')}</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.inputTitle}>{l('Note / Description', 'বিবরণ')}</Text>
          <TextInput
            style={styles.modalNoteInput}
            value={returnNote}
            onChangeText={setReturnNote}
            placeholder={l('e.g. Plot Sale Installment', 'যেমন: প্লট বিক্রয়ের কিস্তি')}
            placeholderTextColor={colors.textSecondary}
          />

          <TouchableOpacity
            style={[styles.modalSubmitBtn, savingReturn && { opacity: 0.6 }]}
            onPress={handleRecordReturn}
            disabled={savingReturn}
          >
            <Text style={styles.modalSubmitBtnText}>{savingReturn ? l('Saving...', 'সংরক্ষণ হচ্ছে...') : l('Save Income', 'আয় সংরক্ষণ করুন')}</Text>
          </TouchableOpacity>
        </View>
      </AppModal>

      {/* Record Expense Modal */}
      <AppModal
        visible={showExpenseModal}
        onClose={() => setShowExpenseModal(false)}
        title={l('Record Investment Expense', 'বিনিয়োগের খরচ লিখুন')}
      >
        <View style={styles.modalContent}>
          <Text style={styles.modalProjectName}>{projectTitle}</Text>
          <Text style={styles.modalProjectSub}>
            {l('Total Invested:', 'মোট বিনিয়োগ:')} {formatMoney(project?.investedAmount || 0)}
          </Text>

          <Text style={styles.inputTitle}>{l('Expense Amount (৳)', 'খরচের পরিমাণ (৳)')}</Text>
          <View style={styles.amountInputRow}>
            <Text style={styles.currencySign}>৳</Text>
            <TextInput
              style={styles.modalAmountInput}
              value={expenseAmount}
              onChangeText={setExpenseAmount}
              placeholder={l('20,000', '২০,০০০')}
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              autoFocus
            />
          </View>

          <Text style={styles.inputTitle}>{l('Paid From', 'যে হিসাব থেকে প্রদান')}</Text>
          <View style={styles.sourceToggleRow}>
            <TouchableOpacity
              style={[styles.sourceToggleBtn, expenseSource === 'bank' && styles.sourceToggleBtnActive]}
              onPress={() => setExpenseSource('bank')}
            >
              <Text style={styles.sourceToggleText}>{l('Bank Account', 'ব্যাংক হিসাব')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sourceToggleBtn, expenseSource === 'cash' && styles.sourceToggleBtnActive]}
              onPress={() => setExpenseSource('cash')}
            >
              <Text style={styles.sourceToggleText}>{l('Cash in Hand', 'হাতে নগদ')}</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.inputTitle}>{l('Expense Purpose', 'খরচের খাত')}</Text>
          <TextInput
            style={styles.modalNoteInput}
            value={expenseNote}
            onChangeText={setExpenseNote}
            placeholder={l('e.g. Materials purchase', 'যেমন: মালামাল ক্রয়')}
            placeholderTextColor={colors.textSecondary}
          />

          <TouchableOpacity
            style={[styles.modalSubmitBtn, savingExpense && { opacity: 0.6 }]}
            onPress={handleRecordExpense}
            disabled={savingExpense}
          >
            <Text style={styles.modalSubmitBtnText}>{savingExpense ? l('Saving...', 'সংরক্ষণ হচ্ছে...') : l('Save Expense', 'খরচ সংরক্ষণ করুন')}</Text>
          </TouchableOpacity>
        </View>
      </AppModal>

      {/* Edit Investment Modal */}
      <AppModal
        visible={showEditModal}
        onClose={() => !savingEdit && setShowEditModal(false)}
        title={l('Edit Investment', 'বিনিয়োগ সম্পাদনা')}
      >
        <View style={styles.modalContent}>
          <Text style={styles.modalProjectName}>{l('Edit Investment', 'বিনিয়োগ সম্পাদনা')}</Text>
          {canCorrectPrincipal && <>
            <Text style={styles.inputTitle}>{l('Invested principal', 'বিনিয়োগের মূলধন')}</Text>
            <TextInput style={styles.modalNoteInput} value={principalInput} onChangeText={setPrincipalInput} editable={!savingEdit} keyboardType="decimal-pad"
              accessibilityLabel={l('Invested principal', 'বিনিয়োগের মূলধন')} />
            {principalChanged && Number.isFinite(revisedPrincipal) && <>
              <Text style={styles.modalProjectSub}>{l('Principal change', 'মূলধন পরিবর্তন')} · {formatMoney(roundMoney(revisedPrincipal - previousPrincipal))}</Text>
              <Text style={styles.inputTitle}>{l('Account for the adjustment', 'সমন্বয়ের হিসাব')}</Text>
              <View style={[styles.sourceToggleRow, { flexWrap: 'wrap' }]}>{accounts
                .filter(a => ['cashier', 'bank', 'bkash', 'nagad'].includes(a.type || ''))
                .map(a => {
                  const method = (a.type === 'cashier' ? 'cash' : a.type) as NewInvestment['paymentMethod'];
                  return <TouchableOpacity key={a.id} disabled={savingEdit} accessibilityRole="radio" accessibilityState={{ checked: correctionMethod === method }}
                    style={[styles.sourceToggleBtn, correctionMethod === method && styles.sourceToggleBtnActive]} onPress={() => setCorrectionMethod(method)}>
                    <Text style={styles.sourceToggleText}>{a.name}</Text>
                  </TouchableOpacity>;
                })}</View>
            </>}
          </>}

          <Text style={styles.inputTitle}>{l('Name', 'নাম')}</Text>
          <TextInput style={styles.modalNoteInput} value={editForm.name} onChangeText={(v) => setField('name', v)} editable={!savingEdit} placeholderTextColor={colors.textSecondary} />

          <Text style={styles.inputTitle}>{l('Type', 'ধরন')}</Text>
          <TextInput style={styles.modalNoteInput} value={editForm.type} onChangeText={(v) => setField('type', v)} editable={!savingEdit} placeholder={l('e.g. Gold, Land', 'যেমন: গোল্ড, জমি')} placeholderTextColor={colors.textSecondary} />

          <Text style={styles.inputTitle}>{l('Manager', 'দায়িত্বে')}</Text>
          <TextInput style={styles.modalNoteInput} value={editForm.manager} onChangeText={(v) => setField('manager', v)} editable={!savingEdit} placeholderTextColor={colors.textSecondary} />

          <Text style={styles.inputTitle}>{l('Location', 'স্থান')}</Text>
          <TextInput style={styles.modalNoteInput} value={editForm.location} onChangeText={(v) => setField('location', v)} editable={!savingEdit} placeholderTextColor={colors.textSecondary} />

          <Text style={styles.inputTitle}>{l('Start', 'শুরু')}</Text>
          <TextInput style={styles.modalNoteInput} value={editForm.startDate} onChangeText={(v) => setField('startDate', v)} editable={!savingEdit} placeholder={l('e.g. September 2026', 'যেমন: সেপ্টেম্বর ২০২৬')} placeholderTextColor={colors.textSecondary} />

          <Text style={styles.inputTitle}>{l('Est. End', 'সম্ভাব্য শেষ')}</Text>
          <TextInput style={styles.modalNoteInput} value={editForm.expectedEnd} onChangeText={(v) => setField('expectedEnd', v)} editable={!savingEdit} placeholder={l('e.g. March 2027', 'যেমন: মার্চ ২০২৭')} placeholderTextColor={colors.textSecondary} />

          <Text style={styles.inputTitle}>{l('Status', 'অবস্থা')}</Text>
          <View style={styles.sourceToggleRow}>
            {([['ongoing', l('Ongoing', 'চলমান')], ['delayed', l('Delayed', 'বিলম্বিত')], ['completed', l('Completed', 'সমাপ্ত')]] as const).map(([value, label]) => (
              <TouchableOpacity
                key={value}
                style={[styles.sourceToggleBtn, editForm.status === value && styles.sourceToggleBtnActive]}
                onPress={() => setField('status', value)}
                disabled={savingEdit}
              >
                <Text style={styles.sourceToggleText}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={[styles.modalSubmitBtn, savingEdit && { opacity: 0.6 }]} onPress={handleSaveEdit} disabled={savingEdit}>
            <Text style={styles.modalSubmitBtnText}>{savingEdit ? l('Saving...', 'সংরক্ষণ হচ্ছে...') : l('Save Changes', 'পরিবর্তন সংরক্ষণ করুন')}</Text>
          </TouchableOpacity>
        </View>
      </AppModal>

      <ActionMenu
        visible={showMenu}
        title={projectTitle}
        onClose={() => setShowMenu(false)}
        actions={[
          ...(role !== 'committee_viewer' ? [{ text: l('Edit investment', 'বিনিয়োগ সম্পাদনা'), onPress: openEdit },
          { text: l('Record Income/Return', 'আয়/ফেরত লিখুন'), onPress: () => setShowIncomeModal(true) },
          { text: l('Record Expense', 'খরচ লিখুন'), onPress: () => setShowExpenseModal(true) }] : []),
          { text: l('View all transactions', 'সব লেনদেন দেখুন'), onPress: () => router.push(`/(admin)/ledger?projectId=${project!.id}` as any) },
        ]}
      />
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  tagsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  tagPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
  },
  tagPillOngoing: {
    backgroundColor: colors.primarySoft,
  },
  tagPillDelayed: {
    backgroundColor: colors.warningSoft,
  },
  tagPillText: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.primary,
  },
  tagPillTextOngoing: {
    color: colors.primary,
  },
  tagPillTextDelayed: {
    color: colors.warning,
  },
  projectMainTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.xxl,
    lineHeight: typography.lineHeight.xxl,
    color: colors.text,
    marginBottom: 4,
  },
  projectMetaLine: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  gridContainer: {
    marginTop: 14,
    gap: 10,
    marginBottom: 12,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  metricCardLabel: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  metricCardVal: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.xl,
    lineHeight: typography.lineHeight.xl,
    color: colors.text,
  },
  profitColor: {
    color: colors.primary,
  },
  lossColor: {
    color: colors.warning,
  },
  recoveryCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  recoveryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  recoveryTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.text,
  },
  recoveryPct: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.textSecondary,
  },
  recoveryTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
    marginVertical: 6,
  },
  recoveryFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  recoverySub: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
    marginTop: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.base,
    lineHeight: typography.lineHeight.base,
    color: colors.text,
  },
  seeAllLink: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.sm,
    lineHeight: typography.lineHeight.sm,
    color: colors.primary,
  },
  transactionsCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  txnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  txnDivider: {
    height: 1,
    backgroundColor: colors.surfaceMuted,
    marginVertical: 6,
  },
  txnIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  txnIconExpense: {
    backgroundColor: colors.surfaceMuted,
  },
  txnIconIncome: {
    backgroundColor: colors.primarySoft,
  },
  txnDetails: {
    flex: 1,
  },
  txnTitle: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.text,
  },
  txnMeta: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  txnAmount: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
  },
  normalAmountColor: {
    color: colors.text,
  },
  docsHeader: {
    marginBottom: 10,
  },
  docsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  docCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  docText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.text,
    marginTop: 6,
  },
  scrollSpacer: {
    height: 100,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: colors.bg,
    gap: 10,
  },
  expenseBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 6,
  },
  expenseBtnText: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.text,
  },
  incomeBtn: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 28,
    backgroundColor: colors.primary,
    gap: 6,
  },
  incomeBtnText: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.subhead,
    lineHeight: typography.lineHeight.subhead,
    color: colors.surface,
  },
  modalContent: {
    paddingVertical: 8,
  },
  modalProjectName: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.base,
    lineHeight: typography.lineHeight.base,
    color: colors.text,
  },
  modalProjectSub: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
    marginBottom: 14,
  },
  inputTitle: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.sm,
    lineHeight: typography.lineHeight.sm,
    color: colors.textSecondary,
    marginBottom: 6,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 14,
    backgroundColor: colors.surface,
  },
  currencySign: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.xl,
    color: colors.text,
    marginRight: 8,
  },
  modalAmountInput: {
    flex: 1,
    height: 44,
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.size.xl,
    color: colors.text,
  },
  sourceToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  sourceToggleBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sourceToggleBtnActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  sourceToggleText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.size.sm,
    lineHeight: typography.lineHeight.sm,
    color: colors.text,
  },
  modalNoteInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.sm,
    color: colors.text,
    marginBottom: 16,
  },
  modalSubmitBtn: {
    backgroundColor: colors.primary,
    borderRadius: 28,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalSubmitBtnText: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.base,
    lineHeight: typography.lineHeight.base,
    color: colors.surface,
  },
});
