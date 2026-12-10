import React, { useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Button, SelectModal } from '../../src/components';
import { Page, pageStyles as styles } from '../../src/components/Page';
import { RemoteDataState } from '../../src/components/RemoteDataState';
import { formatHumanDate } from '../../src/components/DateField';
import { useAuthStore } from '../../src/features/auth/authStore';
import { useCashAccounts } from '../../src/hooks/useCashAccounts';
import { useRemoteQuery } from '../../src/hooks/useRemoteQuery';
import { useLanguage } from '../../src/i18n/useLanguage';
import { fetchProfitAccount, uuid, withdrawYearProfit } from '../../src/lib/api';
import { fiscalYearOf } from '../../src/lib/profitAllocation';
import { isoToday } from '../../src/lib/investment';
import { REMOTE, useSomitiStore } from '../../src/store/somitiStore';

export default function ProfitAccountScreen() {
  const { l, isBengali, formatNum, formatMoneyPrecise: money } = useLanguage();
  const role = useAuthStore(s => s.actualRole);
  const canWithdraw = role === 'admin' || role === 'super_admin';
  const settings = useSomitiStore(s => s.somitiInfo);
  const currentYear = fiscalYearOf(isoToday(), Number(settings.fiscalYearStartMonth) || 7);
  const [year, setYear] = useState<number>();
  const selectedYear = year ?? currentYear;
  const query = useRemoteQuery('profit-account:' + selectedYear, () => fetchProfitAccount(selectedYear));
  const accounts = useCashAccounts();
  const [selecting, setSelecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef<{ key: string; id: string } | null>(null);
  const profit = query.data;
  const needsBackendUpdate = query.error === 'Profit account backend update required';

  const chooseAccount = (method: string) => {
    setSelecting(false);
    if (!canWithdraw || !profit?.available || busy) return;
    const { year: fiscalYear, available } = profit;
    const account = accounts.find(a => (a.type === 'cashier' ? 'cash' : a.type) === method);
    if (!account) return;
    Alert.alert(l('Record full profit withdrawal?', 'পুরো মুনাফা উত্তোলন লিখবেন?'),
      l(`Record ${money(available)} already withdrawn from ${account.name}.`, `${account.name} থেকে বাস্তবে তোলা ${money(available)} হিসাবভুক্ত করুন।`), [
        { text: l('Cancel', 'বাতিল'), style: 'cancel' },
        { text: l('Record withdrawal', 'উত্তোলন লিখুন'), onPress: async () => {
          const key = JSON.stringify([fiscalYear, method, available]);
          if (operation.current?.key !== key) operation.current = { key, id: uuid() };
          setBusy(true);
          setError('');
          try {
            await withdrawYearProfit(operation.current.id, fiscalYear, method, available);
            await useSomitiStore.getState().syncFromServer();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            query.reload();
            setBusy(false);
          }
        } },
      ]);
  };

  return <Page title={l('Profit account', 'মুনাফার হিসাব')}>
    <View style={styles.row}>
      <Button title={l('Previous year', 'আগের বছর')} disabled={busy || selectedYear <= 2000} onPress={() => setYear(selectedYear - 1)} variant="outline" />
      <Text style={styles.title}>{formatNum(String(selectedYear))}</Text>
      <Button title={l('Next year', 'পরের বছর')} disabled={busy || selectedYear >= currentYear} onPress={() => setYear(selectedYear + 1)} variant="outline" />
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.text}>{error}</Text> : null}
    {!REMOTE ? <Text style={styles.text}>{l('Connect to the society to view the profit account.', 'মুনাফার হিসাব দেখতে সমিতির সার্ভারে সংযোগ দিন।')}</Text> : null}
    {needsBackendUpdate ? <Text accessibilityRole="alert" style={styles.text}>
      {l('The server needs an update to show the profit account.', 'মুনাফার হিসাব দেখাতে সার্ভার আপডেট প্রয়োজন।')}
    </Text> : null}
    <RemoteDataState query={query} enabled={!needsBackendUpdate}>{profit && <>
      <View style={styles.card}>
        <Text style={styles.text}>{formatHumanDate(profit.periodStart, isBengali)} – {formatHumanDate(profit.periodEnd, isBengali)}</Text>
        {[
          [l('Investment profit', 'বিনিয়োগের মুনাফা'), profit.gross],
          [l('Other income', 'অন্যান্য আয়'), profit.otherIncome],
          [l('Expenses', 'মোট খরচ'), profit.expenses],
          [l('Net profit', 'নিট মুনাফা'), profit.net],
          [l('Withdrawn', 'উত্তোলন হয়েছে'), profit.paid],
          [l('Available to withdraw', 'উত্তোলনযোগ্য'), profit.available],
        ].map(([label, amount]) => <View key={label} style={styles.row}>
          <Text style={styles.text}>{label}</Text><Text style={styles.title}>{money(Number(amount))}</Text>
        </View>)}
        {!profit.closed ? <Text style={styles.text}>{l('Withdrawal opens after the fiscal year ends.', 'অর্থবছর শেষ হলে উত্তোলন করা যাবে।')}</Text> : null}
      </View>
      {canWithdraw && profit.available > 0 ? <Button title={l('Record year-end withdrawal', 'বছরশেষের উত্তোলন লিখুন')} loading={busy} onPress={() => setSelecting(true)} /> : null}
    </>}</RemoteDataState>
    <SelectModal visible={selecting} title={l('Account used for withdrawal', 'যে হিসাব থেকে টাকা তোলা হয়েছে')} value="" onClose={() => setSelecting(false)}
      options={accounts.filter(a => ['cashier', 'bank', 'bkash', 'nagad'].includes(a.type || '')).map(a => ({ value: a.type === 'cashier' ? 'cash' : a.type!, label: a.name }))}
      onSelect={chooseAccount} />
  </Page>;
}
