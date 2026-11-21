import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useExpenses } from '../../context/ExpensesContext';
import { formatINR } from '../../lib/currency';
import { toNoonISO, toTodayLocalKey } from '../../lib/month';
import { validateLoanInput } from '../../lib/loans';
import { rupees } from '../../lib/expenses';
import { getPeople } from '../../lib/people';
import { buildUnifiedDues, matchPeopleByName } from '../../lib/dues';
import type { LoanType, Person } from '../../types/expense';
import type { CounterpartyRef } from '../../types/ledger';
import { useKeyboardAware } from '../../hooks/useKeyboardAware';
import { useKit } from '@/context/ThemeContext';

function toDayInput(): string {
  return toTodayLocalKey();
}

function toISODate(day: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return toNoonISO(day);
  return toNoonISO(toTodayLocalKey());
}

function DueCard({
  name,
  amountMinor,
  direction,
  onSettle,
}: {
  name: string;
  amountMinor: number;
  direction: 'toGet' | 'toPay';
  onSettle: () => void;
}) {
  const { tokens: t } = useKit();
  const accent = direction === 'toGet' ? t.green : t.danger;
  return (
    <View style={{ backgroundColor: t.surface, borderRadius: 20, marginBottom: 14, padding: 16, borderWidth: 1, borderColor: t.rule }}>
      <View style={{ flexDirection: 'row', borderLeftWidth: 5, borderLeftColor: accent, borderRadius: 6, paddingLeft: 12 }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.field, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
          <Text style={{ color: accent, fontSize: 18, fontWeight: '700' }}>{name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>{name}</Text>
          <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }}>
            {direction === 'toGet' ? 'Owes you · lent pending' : 'You owe · borrowed pending'}
          </Text>
          <Text style={{ color: accent, fontSize: 26, fontWeight: '800', marginTop: 8 }}>
            {formatINR(rupees(amountMinor))}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }}>
        <Pressable
          onPress={onSettle}
          style={{ backgroundColor: accent, borderRadius: 16, paddingHorizontal: 20, paddingVertical: 9 }}
        >
          <Text style={{ color: t.ground, fontWeight: '700', fontSize: 13 }}>
            {direction === 'toGet' ? 'Settle received' : 'Settle payment'}
          </Text>
        </Pressable>
        <Pressable onPress={() => router.push('/people' as never)}>
          <Text style={{ color: t.sub, fontSize: 12 }}>View profile ›</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function LoansScreen() {
  const { tokens: t } = useKit();
  const { addLoan, recordSettlement, financialState } = useExpenses();
  const [people, setPeople] = useState<Person[]>([]);
  const [tab, setTab] = useState<'balances' | 'new'>('balances');

  useEffect(() => {
    let active = true;
    getPeople(false).then((list) => { if (active) setPeople(list); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const { toGet, toPay } = useMemo(
    () => buildUnifiedDues(
      financialState.ledgerEntries,
      people,
      financialState.loanMappings,
      financialState.legacyCounterparties,
    ),
    [financialState.ledgerEntries, financialState.loanMappings, financialState.legacyCounterparties, people],
  );

  const totalReceivableMinor = toGet.reduce((s, row) => s + row.amountMinor, 0);
  const totalPayableMinor = toPay.reduce((s, row) => s + row.amountMinor, 0);
  const overallNetMinor = totalReceivableMinor - totalPayableMinor;

  const [person, setPerson] = useState('');
  const suggestions = matchPeopleByName(people, person);
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<LoanType>('lent');
  const [date, setDate] = useState(() => toDayInput());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  const scrollViewRef = useRef<ScrollView>(null);
  const loanFormY = useRef<number>(0);
  const { bottomPadding } = useKeyboardAware({ basePadding: 40, extraPadding: 60 });

  const handleFocusLoanField = () => {
    if (scrollViewRef.current && loanFormY.current > 0) {
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({
          y: Math.max(0, loanFormY.current - 20),
          animated: true,
        });
      }, 100);
    }
  };

  const handleAdd = async () => {
    const parsed = Number(amount);
    const isoDate = toISODate(date);
    const errs = validateLoanInput({ person, amount: parsed, type, date: isoDate, note });
    setErrors(errs);
    if (errs.length > 0) return;
    const now = new Date().toISOString();
    await addLoan({
      id: `loan_${Date.now()}`,
      type,
      person: person.trim(),
      amount: parsed,
      dateGiven: isoDate,
      note: note ? note : undefined,
      status: 'pending',
      createdAt: now,
    });
    setPerson('');
    setAmount('');
    setNote('');
    setDate(toDayInput());
    setErrors([]);
    setTab('balances');
  };

  const handleSettleDue = (
    row: { name: string; amountMinor: number; counterparty: CounterpartyRef },
    direction: 'received' | 'sent',
  ) => {
    Alert.alert(
      direction === 'received' ? 'Record money received?' : 'Record money sent?',
      `${row.name} • ${formatINR(rupees(row.amountMinor))}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Record',
          onPress: async () => {
            const res = await recordSettlement({
              counterparty: row.counterparty,
              amountMinor: row.amountMinor,
              direction,
              date: toNoonISO(toTodayLocalKey()),
              allocations: [{ sourceType: 'general_net', sourceId: 'general_net', allocatedAmountMinor: row.amountMinor }],
            });
            if (!res.success) Alert.alert('Could not record settlement', res.error ?? 'Please try again.');
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      ref={scrollViewRef}
      style={{ flex: 1, backgroundColor: t.ground }}
      contentContainerStyle={{ paddingBottom: bottomPadding }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <View style={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', backgroundColor: t.field, borderRadius: 21, padding: 4 }}>
          {(['balances', 'new'] as const).map((key) => (
            <Pressable
              key={key}
              onPress={() => setTab(key)}
              style={{ flex: 1, borderRadius: 17, paddingVertical: 9, backgroundColor: tab === key ? t.accent : 'transparent' }}
            >
              <Text style={{ textAlign: 'center', fontSize: 13, fontWeight: tab === key ? '700' : '400', color: tab === key ? t.text : t.sub }}>
                {key === 'balances' ? 'Balances' : 'New entry'}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === 'balances' ? (
          <View style={{ marginTop: 18 }}>
            <View style={{ backgroundColor: t.accent, borderRadius: 22, padding: 20 }}>
              <Text style={{ color: t.text, fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>NET POSITION</Text>
              <Text style={{ color: t.text, fontSize: 34, fontWeight: '800', marginTop: 8 }}>
                {overallNetMinor === 0
                  ? '₹0.00'
                  : `${overallNetMinor < 0 ? '-' : '+'}${formatINR(rupees(Math.abs(overallNetMinor)))}`}
              </Text>
              <Text style={{ color: t.text, fontSize: 12, opacity: 0.85, marginTop: 4 }}>
                {overallNetMinor > 0 ? 'Owed to you' : overallNetMinor < 0 ? 'You owe overall' : 'All settled'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                <View style={{ backgroundColor: t.text, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: t.accent, fontSize: 11, fontWeight: '700' }}>TO GET {formatINR(rupees(totalReceivableMinor))}</Text>
                </View>
                <View style={{ backgroundColor: t.text, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: t.accent, fontSize: 11, fontWeight: '700' }}>TO PAY {formatINR(rupees(totalPayableMinor))}</Text>
                </View>
              </View>
            </View>

            <Text style={{ color: t.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 10 }}>To get</Text>
            {toGet.length === 0 ? (
              <View style={{ backgroundColor: t.surface, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: t.rule }}>
                <Text style={{ color: t.sub }}>Nothing to get</Text>
              </View>
            ) : (
              toGet.map((row) => (
                <DueCard
                  key={row.key}
                  name={row.name}
                  amountMinor={row.amountMinor}
                  direction="toGet"
                  onSettle={() => handleSettleDue(row, 'received')}
                />
              ))
            )}

            <Text style={{ color: t.text, fontSize: 15, fontWeight: '700', marginTop: 10, marginBottom: 10 }}>To pay</Text>
            {toPay.length === 0 ? (
              <View style={{ backgroundColor: t.surface, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: t.rule }}>
                <Text style={{ color: t.sub }}>Nothing to pay</Text>
              </View>
            ) : (
              toPay.map((row) => (
                <DueCard
                  key={row.key}
                  name={row.name}
                  amountMinor={row.amountMinor}
                  direction="toPay"
                  onSettle={() => handleSettleDue(row, 'sent')}
                />
              ))
            )}
          </View>
        ) : (
          <View
            onLayout={(e) => { loanFormY.current = e.nativeEvent.layout.y; }}
            style={{ backgroundColor: t.surface, borderRadius: 20, marginTop: 18, padding: 18, borderWidth: 1, borderColor: t.rule }}
          >
            <Text style={{ fontSize: 16, fontWeight: '700', color: t.text }}>New entry</Text>

            <Text style={{ fontSize: 12, color: t.sub, marginTop: 18 }}>Amount</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="₹ 0.00"
              placeholderTextColor={t.dim}
              keyboardType="numeric"
              testID="amount-input"
              onFocus={handleFocusLoanField}
              style={{ fontSize: 28, fontWeight: '700', color: t.text, paddingVertical: 8 }}
            />

            <View style={{ flexDirection: 'row', backgroundColor: t.field, borderRadius: 21, padding: 4, marginTop: 10 }}>
              {(['lent', 'borrowed'] as LoanType[]).map((lt) => (
                <Pressable
                  key={lt}
                  onPress={() => setType(lt)}
                  testID={`type-${lt}`}
                  style={{ flex: 1, borderRadius: 17, paddingVertical: 8, backgroundColor: type === lt ? t.accent : 'transparent' }}
                >
                  <Text style={{ color: type === lt ? t.text : t.sub, fontSize: 12, fontWeight: '600', textAlign: 'center' }}>
                    {lt === 'lent' ? 'Lent · to get' : 'Borrowed · to pay'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={{ fontSize: 12, color: t.sub, marginTop: 20 }}>Person</Text>
            <TextInput
              value={person}
              onChangeText={setPerson}
              placeholder="Name"
              placeholderTextColor={t.dim}
              testID="person-input"
              onFocus={handleFocusLoanField}
              style={{ backgroundColor: t.field, borderRadius: 14, padding: 12, color: t.text, marginTop: 8 }}
            />
            {suggestions.length > 0 && (
              <View style={{ marginTop: 6, borderRadius: 12, overflow: 'hidden', backgroundColor: t.field }}>
                {suggestions.map((p) => (
                  <Pressable
                    key={p.id}
                    testID={`person-suggestion-${p.id}`}
                    onPress={() => { setPerson(p.name); setErrors([]); }}
                    style={{ paddingVertical: 10, paddingHorizontal: 12 }}
                  >
                    <Text style={{ fontSize: 13, color: t.accent }}>{p.name}  ✓</Text>
                  </Pressable>
                ))}
              </View>
            )}

            <Text style={{ fontSize: 12, color: t.sub, marginTop: 20 }}>Date</Text>
            <TextInput
              value={date}
              onChangeText={setDate}
              placeholder="yyyy-MM-dd"
              placeholderTextColor={t.dim}
              testID="date-input"
              onFocus={handleFocusLoanField}
              style={{ backgroundColor: t.field, borderRadius: 14, padding: 12, color: t.text, marginTop: 8 }}
            />

            <Text style={{ fontSize: 12, color: t.sub, marginTop: 20 }}>Note (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note"
              placeholderTextColor={t.dim}
              testID="note-input"
              onFocus={handleFocusLoanField}
              style={{ backgroundColor: t.field, borderRadius: 14, padding: 12, color: t.text, marginTop: 8 }}
            />

            {errors.length > 0 && (
              <View style={{ marginTop: 12 }}>
                {errors.map((err) => (
                  <Text key={err} style={{ color: t.danger, fontSize: 12, marginBottom: 4 }}>{err}</Text>
                ))}
              </View>
            )}

            <Pressable
              onPress={handleAdd}
              testID="add-loan-button"
              style={{ backgroundColor: t.accent, borderRadius: 23, paddingVertical: 14, alignItems: 'center', marginTop: 22 }}
            >
              <Text style={{ color: t.text, fontWeight: '700', fontSize: 15 }}>Save entry</Text>
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}
