import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useExpenses } from '../../context/ExpensesContext';
import { formatINR } from '../../lib/currency';
import { toNoonISO, toTodayLocalKey } from '../../lib/month';
import { validateLoanInput } from '../../lib/loans';
import { rupees } from '../../lib/expenses';
import { getPeople } from '../../lib/people';
import { buildUnifiedDues, matchPeopleByName } from '../../lib/dues';
import type { Loan, LoanType, Person } from '../../types/expense';
import { useKeyboardAware } from '../../hooks/useKeyboardAware';
import { useKit } from '@/context/ThemeContext';

function toDayInput(): string {
  return toTodayLocalKey();
}

function toISODate(day: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return toNoonISO(day);
  return toNoonISO(toTodayLocalKey());
}

function LoanCard({ loan, onSettle }: { loan: Loan; onSettle?: (loan: Loan) => void }) {
  const { tokens: t } = useKit();
  return (
    <View
      style={{
        backgroundColor: t.white,
        padding: 12,
        borderBottomWidth: 1,
        borderColor: t.rule,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={{ fontWeight: '600' }}>{loan.person}</Text>
        <Text style={{ color: '#6B7280', fontSize: 12 }}>
          {loan.dateGiven.slice(0, 10)}
          {loan.note ? ` • ${loan.note}` : ''}
          {loan.status === 'settled' && loan.settledDate ? ` • settled ${loan.settledDate.slice(0, 10)}` : ''}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{formatINR(loan.amount)}</Text>
        {onSettle && (
          <Pressable
            onPress={() => onSettle(loan)}
            style={{ marginTop: 6, backgroundColor: t.green, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}
          >
            <Text style={{ color: t.white, fontSize: 13, fontWeight: '700' }}>Settle</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export default function LoansScreen() {
  const { tokens: t } = useKit();
  const { loans, addLoan, settleLoan, recordSettlement, financialState } = useExpenses();
  const [people, setPeople] = useState<Person[]>([]);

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

  const settled = useMemo(
    () => loans.filter((l) => l.status === 'settled'),
    [loans],
  );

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
  };

  const handleSettleDue = (row: { name: string; amountMinor: number; counterparty: import('../../types/ledger').CounterpartyRef }, direction: 'received' | 'sent') => {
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

  const handleSettle = (loan: Loan) => {
    const settledISO = toNoonISO(toTodayLocalKey());
    const message =
      loan.type === 'borrowed'
        ? `Settling will add a Loan Repayment expense in the settled month (${settledISO.slice(0, 7)}).`
        : 'Settling will only mark the loan as settled.';
    Alert.alert('Settle loan?', `${loan.person} • ${formatINR(loan.amount)}\n${message}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Settle', onPress: () => settleLoan(loan.id, settledISO) },
    ]);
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
        {/* Unified Ledger Balance Overview */}
        <View
          style={{
            backgroundColor: t.white,
            borderRadius: 16,
            padding: 16,
            marginBottom: 16,
            borderWidth: 1,
            borderColor: t.rule,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#6B7280', textTransform: 'uppercase', marginBottom: 8 }}>
            Unified Ledger Net Position
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ fontSize: 14, color: '#374151', fontWeight: '600' }}>Overall Net Balance:</Text>
            <Text
              style={{
                fontSize: 18,
                fontWeight: '700',
                color: overallNetMinor > 0 ? t.green : overallNetMinor < 0 ? '#EF4444' : '#6B7280',
              }}
            >
              {overallNetMinor > 0
                ? `+${formatINR(rupees(overallNetMinor))} (Owed to you)`
                : overallNetMinor < 0
                ? `-${formatINR(rupees(Math.abs(overallNetMinor)))} (You owe)`
                : '₹0 (Settled)'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: '#F3F4F6', paddingTop: 10 }}>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={{ fontSize: 11, color: '#6B7280', marginBottom: 2 }}>Total to Get</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.green }}>
                {formatINR(rupees(totalReceivableMinor))}
              </Text>
            </View>
            <View style={{ width: 1, backgroundColor: t.rule }} />
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={{ fontSize: 11, color: '#6B7280', marginBottom: 2 }}>Total to Pay</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#EF4444' }}>
                {formatINR(rupees(totalPayableMinor))}
              </Text>
            </View>
          </View>
        </View>

        <View
          onLayout={(e) => {
            loanFormY.current = e.nativeEvent.layout.y;
          }}
          style={{ backgroundColor: t.white, borderRadius: 12, borderWidth: 1, borderColor: t.rule, overflow: 'hidden' }}
        >
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: t.rule }}>
            <Text style={{ fontSize: 15, fontWeight: '700' }}>Add loan</Text>
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: t.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Person</Text>
            <TextInput
              value={person}
              onChangeText={setPerson}
              placeholder="Name"
              testID="person-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: t.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
            {suggestions.length > 0 && (
              <View style={{ marginTop: 6, borderWidth: 1, borderColor: t.rule, borderRadius: 8, overflow: 'hidden' }}>
                {suggestions.map((p) => (
                  <Pressable
                    key={p.id}
                    testID={`person-suggestion-${p.id}`}
                    onPress={() => { setPerson(p.name); setErrors([]); }}
                    style={{ paddingVertical: 10, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: t.rule }}
                  >
                    <Text style={{ fontSize: 14, color: t.ink }}>{p.name}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: t.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Amount (₹)</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0"
              keyboardType="numeric"
              testID="amount-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: t.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: t.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Type</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['lent', 'borrowed'] as LoanType[]).map((lt) => {
                const selected = lt === type;
                return (
                  <Pressable
                    key={lt}
                    onPress={() => setType(lt)}
                    testID={`type-${lt}`}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: selected ? t.green : t.rule,
                      backgroundColor: selected ? t.green : t.white,
                    }}
                  >
                    <Text style={{ color: selected ? t.white : '#111827', fontSize: 13, fontWeight: '600' }}>
                      {lt === 'lent' ? 'Lent (To Get)' : 'Borrowed (To Pay)'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: t.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Date (yyyy-MM-dd)</Text>
            <TextInput
              value={date}
              onChangeText={setDate}
              placeholder="yyyy-MM-dd"
              testID="date-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: t.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: t.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Note (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note"
              testID="note-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: t.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          {errors.length > 0 && (
            <View style={{ padding: 16, borderBottomWidth: 1, borderColor: t.rule }}>
              {errors.map((e) => (
                <Text key={e} style={{ color: '#DC2626', fontSize: 13, marginBottom: 4 }}>
                  {e}
                </Text>
              ))}
            </View>
          )}
          <View style={{ padding: 16 }}>
            <Pressable
              onPress={handleAdd}
              testID="add-loan-button"
              style={{ backgroundColor: t.green, borderRadius: 8, padding: 14, alignItems: 'center' }}
            >
              <Text style={{ color: t.white, fontSize: 16, fontWeight: '700' }}>Add Loan</Text>
            </Pressable>
          </View>
        </View>

        {(['toPay', 'toGet'] as const).map((section) => {
          const rows = section === 'toPay' ? toPay : toGet;
          const label = section === 'toPay' ? 'To pay' : 'To get';
          return (
            <View key={section} style={{ marginTop: 18 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{label}</Text>
                <Text style={{ fontSize: 12, color: t.sub }}>{rows.length} {rows.length === 1 ? 'person' : 'people'}</Text>
              </View>
              {rows.length === 0 ? (
                <View style={{ backgroundColor: t.surface, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: t.rule }}>
                  <Text style={{ color: t.sub, fontSize: 13 }}>Nothing {section === 'toPay' ? 'to pay' : 'to get'}</Text>
                </View>
              ) : (
                <View style={{ backgroundColor: t.surface, borderRadius: 12, borderWidth: 1, borderColor: t.rule, overflow: 'hidden' }}>
                  {rows.map((row, index) => (
                    <View
                      key={row.key}
                      style={{
                        padding: 14,
                        borderBottomWidth: index === rows.length - 1 ? 0 : 1,
                        borderBottomColor: t.rule,
                        flexDirection: 'row',
                        alignItems: 'center',
                      }}
                    >
                      <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.field, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: t.green }}>{row.name.slice(0, 1).toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={{ fontSize: 14, color: t.ink }}>{row.name}</Text>
                        <Text style={{ fontSize: 11, color: t.sub, marginTop: 2 }}>{section === 'toPay' ? 'You owe' : 'Owes you'}</Text>
                      </View>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: section === 'toPay' ? t.danger : t.green }}>
                        {formatINR(rupees(row.amountMinor))}
                      </Text>
                      <Pressable
                        onPress={() => handleSettleDue(row, section === 'toPay' ? 'sent' : 'received')}
                        style={{ marginLeft: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: t.field }}
                      >
                        <Text style={{ fontSize: 12, color: t.green, fontWeight: '700' }}>Settle</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
        })}

        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 15, fontWeight: '700' }}>Settled history</Text>
        {settled.length === 0 ? (
          <View style={{ backgroundColor: t.white, borderRadius: 12, borderWidth: 1, borderColor: t.rule, padding: 16 }}>
            <Text style={{ color: '#6B7280' }}>No settled loans</Text>
          </View>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: t.rule, overflow: 'hidden' }}>
            {settled.map((l) => (
              <LoanCard key={l.id} loan={l} />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
