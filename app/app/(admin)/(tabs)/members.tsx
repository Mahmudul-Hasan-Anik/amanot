import { formatHumanDate } from '../../../src/components/DateField';
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../../../src/theme/colors';
import { typography } from '../../../src/theme/typography';
import { Card } from '../../../src/components/Card';
import { Avatar } from '../../../src/components/Avatar';
import { SearchBar } from '../../../src/components/SearchBar';
import { FilterChip } from '../../../src/components/FilterChip';
import { MEMBER_CATEGORIES, compareMembersById } from '../../../src/lib/memberIdentity';
import { Member } from '../../../src/mocks/mockData';
import { useSomitiStore } from '../../../src/store/somitiStore';
import { useAuthStore } from '../../../src/features/auth/authStore';
import { useLanguage } from '../../../src/i18n/useLanguage';
import { SelectModal } from '../../../src/components/SelectModal';
import { toEnglishDigits } from '../../../src/lib/money';

type FilterType = 'all' | 'active' | 'general' | 'shareholder' | 'director' | 'inactive';

export default function MembersScreen() {
  const router = useRouter();
  const members = useSomitiStore(s => s.members);
  const transactions = useSomitiStore(s => s.transactions);
  const { l, formatNum, formatMoney, language, isBengali } = useLanguage();
  // Latest deposit per member from the loaded khata (most recent first).
  const lastDeposit = useMemo(() => { const map = new Map<string, string>(); for (const t of transactions) if (t.type === 'deposit' && !t.voided && t.dateISO && !map.has(t.memberId)) map.set(t.memberId, t.dateISO); return map; }, [transactions]);
  const viewer = useAuthStore(s => s.actualRole === 'committee_viewer');
  const totalSavings = useMemo(() => members.reduce((sum, m) => sum + Math.max(0,(m.totalDeposit || 0)-(m.profitBalance || 0)), 0), [members]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  const [showFilter, setShowFilter] = useState(false);
  const [showSort, setShowSort] = useState(false);
  // The default "all" view is the membership register, so keep its natural
  // member-number order.  A cashier can still choose savings/name ordering.
  const [sortBy, setSortBy] = useState('code');
  const sortOptions = [
    { value: 'name', label: l('Name', 'নাম') },
    { value: 'code', label: l('Member ID', 'সদস্য আইডি') },
    { value: 'savings', label: l('Highest savings first', 'বেশি সঞ্চয় আগে') },
  ];

  // Aggregated totals matching Somiti level counts
  const totalCount = members.length;
  const activeCount = members.filter((m) => m.status !== 'inactive').length;
  const inactiveCount = members.filter((m) => m.status === 'inactive').length;

  const filteredMembers = useMemo(() => {
    const query = toEnglishDigits(searchQuery).toLowerCase().trim();
    return members.filter((m) => {
      if (activeFilter === 'active' && m.status === 'inactive') return false;
      if (['general','shareholder','director'].includes(activeFilter) && m.memberCategory!==activeFilter) return false;
      if (activeFilter === 'inactive' && m.status !== 'inactive') return false;

      if (query.length > 0) {
        return (
          toEnglishDigits(m.name).toLowerCase().includes(query) ||
          toEnglishDigits(m.code).toLowerCase().includes(query) ||
          toEnglishDigits(m.phone).includes(query) || `${m.fatherName||''} ${m.motherName||''}`.toLowerCase().includes(query)
        );
      }
      return true;
    }).sort((a, b) => {
      if (sortBy === 'savings') return b.totalDeposit-a.totalDeposit;
      if (sortBy === 'code') return compareMembersById(a, b);
      return a.name.localeCompare(b.name, language);
    });
  }, [members, searchQuery, activeFilter, sortBy, language]);

  const renderMemberItem = ({ item, index }: { item: Member; index: number }) => {
    const last = lastDeposit.get(item.id);
    return (
      <TouchableOpacity onPress={() => router.push(`/(admin)/member/${item.id}`)} activeOpacity={0.7}>
        <Card style={styles.memberCard}>
          <View style={styles.memberLeft}>
            <Avatar photoUri={item.photoUri} name={item.name} size="md" index={index} />
            <View style={styles.memberInfo}>
              <Text style={styles.memberName} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.memberCodeAndRate} numberOfLines={1}>
                {item.code}{last ? ` · ${l('last deposit', 'শেষ জমা')} ${formatHumanDate(last, isBengali)}` : ''}
              </Text>
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[styles.balance, item.status === 'inactive' && { color: colors.textSecondary }]}>{formatMoney(item.totalDeposit || 0)}</Text>
            {item.status === 'inactive' ? <Text style={styles.inactiveText}>{l('Inactive', 'নিষ্ক্রিয়')}</Text> : null}
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.bg} />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>{l('Members', 'সদস্য')}</Text>
          <Text style={styles.headerSubtitle}>
            {formatNum(totalCount)} {l('members ·', 'জন ·')} {formatNum(activeCount)} {l('active', 'সক্রিয়')} · {l('savings', 'মোট সঞ্চয়')} {formatMoney(totalSavings)}
          </Text>
        </View>
        <View style={{ flex: 1 }} />
        {!viewer && <TouchableOpacity style={[styles.menuBtn, { marginRight: 8 }]} accessibilityRole="button" accessibilityLabel={l('New member', 'নতুন সদস্য')} onPress={() => router.push('/(admin)/member/new')} activeOpacity={0.7}>
          <Ionicons name="person-add-outline" size={20} color={colors.primary} />
        </TouchableOpacity>}

        <TouchableOpacity style={styles.menuBtn} accessibilityRole="button" accessibilityLabel={l('Sort members', 'সদস্য সাজান')} onPress={() => setShowSort(true)} activeOpacity={0.7}>
          <Ionicons name="swap-vertical" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        {/* Search Bar - Pill in surfaceMuted */}
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={l('Name, ID or phone number', 'নাম, আইডি বা ফোন নম্বর')}
        />

        {/* Filter Chips Horizontal Row */}
        <View style={styles.filtersWrapper}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filtersRow}
          >
            <FilterChip
              label={l('All', 'সব')}
              count={formatNum(totalCount)}
              selected={activeFilter === 'all'}
              onPress={() => setActiveFilter('all')}
            />
            <FilterChip
              label={l('Active', 'সক্রিয়')}
              count={formatNum(activeCount)}
              selected={activeFilter === 'active'}
              onPress={() => setActiveFilter('active')}
            />
            {MEMBER_CATEGORIES.map(c=><FilterChip key={c.value} label={l(c.en,c.bn)} count={formatNum(members.filter(m=>m.memberCategory===c.value).length)} selected={activeFilter===c.value} onPress={()=>setActiveFilter(c.value)}/>)}
            <FilterChip
              label={l('Inactive', 'নিষ্ক্রিয়')}
              count={formatNum(inactiveCount)}
              selected={activeFilter === 'inactive'}
              onPress={() => setActiveFilter('inactive')}
            />
          </ScrollView>
        </View>

        {/* Sort & Filter Bar */}
        <View style={styles.sortFilterBar}>
          <TouchableOpacity accessibilityRole="button" onPress={() => setShowSort(true)}>
            <Text style={styles.sortText}>{l('Sort: ', 'সাজানো: ')}{sortOptions.find(option => option.value === sortBy)?.label}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.filterBtn} accessibilityRole="button" onPress={() => setShowFilter(true)} activeOpacity={0.7}>
            <Ionicons name="funnel-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.filterBtnText}>{l('Filter', 'ফিল্টার')}</Text>
          </TouchableOpacity>
        </View>

        {/* Member List */}
        <FlatList
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          data={filteredMembers}
          keyExtractor={(item) => item.id}
          renderItem={renderMemberItem}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.sortText}>{l('No matching members', 'কোনো সদস্য পাওয়া যায়নি')}</Text>}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContainer}
        />
      </View>

      <SelectModal visible={showSort} title={l('Sort members', 'সদস্য সাজান')} value={sortBy} options={sortOptions} onSelect={setSortBy} onClose={() => setShowSort(false)} />
      <SelectModal visible={showFilter} title={l('Filter members', 'সদস্য বাছাই করুন')} value={activeFilter}
        options={[{value:'all',label:l('All','সব')},{value:'active',label:l('Active','সক্রিয়')},...MEMBER_CATEGORIES.map(c=>({value:c.value,label:l(c.en,c.bn)})),{value:'inactive',label:l('Inactive','নিষ্ক্রিয়')}]}
        onSelect={value => setActiveFilter(value as FilterType)} onClose={() => setShowFilter(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  balance: { fontFamily: typography.fontFamily.bold, fontSize: 15, color: colors.primary },
  inactiveText: { fontFamily: typography.fontFamily.medium, fontSize: 11, color: colors.warning },
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 8,
    backgroundColor: colors.bg,
  },
  headerTitle: {
    fontFamily: 'HindSiliguri-Bold',
    fontSize: typography.size.xxl,
    lineHeight: typography.lineHeight.xxl,
    color: colors.text,
  },
  headerSubtitle: {
    fontFamily: 'HindSiliguri-Regular',
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  menuBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  filtersWrapper: {
    marginBottom: 8,
  },
  filtersRow: {
    flexDirection: 'row',
    paddingVertical: 2,
  },
  sortFilterBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sortText: {
    fontFamily: 'HindSiliguri-Regular',
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  filterBtnText: {
    fontFamily: 'HindSiliguri-Medium',
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
  },
  listContainer: {
    paddingBottom: 90,
  },
  memberCard: {
    padding: 12,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  memberLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    fontFamily: 'HindSiliguri-Bold',
    fontSize: typography.size.base,
    lineHeight: typography.lineHeight.base,
    color: colors.text,
  },
  memberCodeAndRate: {
    fontFamily: 'HindSiliguri-Regular',
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusTag: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTagText: {
    fontFamily: 'HindSiliguri-SemiBold',
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
    fontWeight: '600',
  },
});
