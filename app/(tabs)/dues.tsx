import { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useExpenses } from '../../context/ExpensesContext';
import { formatINR } from '../../lib/currency';
import { toNoonISO, toTodayLocalKey } from '../../lib/month';
import { splitLoans, validateLoanInput } from '../../lib/loans';
import { rupees } from '../../lib/expenses';
import type { Loan, LoanType } from '../../types/expense';
import { useKeyboardAware } from '../../hooks/useKeyboardAware';
import { Kit } from '@/constants/KitTheme';

function toDayInput(): string {
  return toTodayLocalKey();
}

function toISODate(day: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return toNoonISO(day);
  return toNoonISO(toTodayLocalKey());
}

function LoanCard({ loan, onSettle }: { loan: Loan; onSettle?: (loan: Loan) => void }) {
  return (
    <View
      style={{
        backgroundColor: Kit.white,
        padding: 12,
        borderBottomWidth: 1,
        borderColor: Kit.rule,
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
            style={{ marginTop: 6, backgroundColor: Kit.green, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}
          >
            <Text style={{ color: Kit.white, fontSize: 13, fontWeight: '700' }}>Settle</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export default function LoansScreen() {
  const { loans, addLoan, settleLoan, financialState } = useExpenses();

  const { totalReceivableMinor, totalPayableMinor, overallNetMinor } = useMemo(() => {
    const counterpartyTotals = new Map<string, number>();
    for (const entry of financialState.ledgerEntries) {
      const key =
        entry.counterparty.type === 'person'
          ? `person:${entry.counterparty.personId}`
          : `legacy:${entry.counterparty.counterpartyId}`;
      const cur = counterpartyTotals.get(key) || 0;
      counterpartyTotals.set(key, cur + entry.signedDeltaMinor);
    }

    let rec = 0;
    let pay = 0;
    for (const bal of counterpartyTotals.values()) {
      if (bal > 0) rec += bal;
      else if (bal < 0) pay += Math.abs(bal);
    }
    return {
      totalReceivableMinor: rec,
      totalPayableMinor: pay,
      overallNetMinor: rec - pay,
    };
  }, [financialState.ledgerEntries]);

  const { toPay, toGet, settled } = useMemo(() => {
    const s = splitLoans(loans);
    const byGivenDesc = (a: Loan, b: Loan) => b.dateGiven.localeCompare(a.dateGiven);
    return {
      toPay: [...s.toPay].sort(byGivenDesc),
      toGet: [...s.toGet].sort(byGivenDesc),
      settled: [...s.settled].sort((a, b) => (b.settledDate ?? b.dateGiven).localeCompare(a.settledDate ?? a.dateGiven)),
    };
  }, [loans]);

  const [person, setPerson] = useState('');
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
      style={{ flex: 1, backgroundColor: Kit.ground }}
      contentContainerStyle={{ paddingBottom: bottomPadding }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <View style={{ padding: 16 }}>
        {/* Unified Ledger Balance Overview */}
        <View
          style={{
            backgroundColor: Kit.white,
            borderRadius: 16,
            padding: 16,
            marginBottom: 16,
            borderWidth: 1,
            borderColor: Kit.rule,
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
                color: overallNetMinor > 0 ? Kit.green : overallNetMinor < 0 ? '#EF4444' : '#6B7280',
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
              <Text style={{ fontSize: 14, fontWeight: '700', color: Kit.green }}>
                {formatINR(rupees(totalReceivableMinor))}
              </Text>
            </View>
            <View style={{ width: 1, backgroundColor: Kit.rule }} />
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={{ fontSize: 11, color: '#6B7280', marginBottom: 2 }}>Total to Pay</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#EF4444' }}>
                {formatINR(rupees(totalPayableMinor))}
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          onPress={() => router.push('/people' as any)}
          style={{
            backgroundColor: Kit.green,
            borderRadius: 12,
            padding: 14,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="people" size={24} color="#fff" />
            <View>
              <Text style={{ color: Kit.white, fontSize: 16, fontWeight: '700' }}>People Directory</Text>
              <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12 }}>Manage contacts & balances</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#fff" />
        </Pressable>

        <View
          onLayout={(e) => {
            loanFormY.current = e.nativeEvent.layout.y;
          }}
          style={{ backgroundColor: Kit.white, borderRadius: 12, borderWidth: 1, borderColor: Kit.rule, overflow: 'hidden' }}
        >
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
            <Text style={{ fontSize: 15, fontWeight: '700' }}>Add loan</Text>
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Person</Text>
            <TextInput
              value={person}
              onChangeText={setPerson}
              placeholder="Name"
              testID="person-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: Kit.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Amount (₹)</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0"
              keyboardType="numeric"
              testID="amount-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: Kit.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Type</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['lent', 'borrowed'] as LoanType[]).map((t) => {
                const selected = t === type;
                return (
                  <Pressable
                    key={t}
                    onPress={() => setType(t)}
                    testID={`type-${t}`}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: selected ? Kit.green : Kit.rule,
                      backgroundColor: selected ? Kit.green : Kit.white,
                    }}
                  >
                    <Text style={{ color: selected ? Kit.white : '#111827', fontSize: 13, fontWeight: '600' }}>
                      {t === 'lent' ? 'Lent (To Get)' : 'Borrowed (To Pay)'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Date (yyyy-MM-dd)</Text>
            <TextInput
              value={date}
              onChangeText={setDate}
              placeholder="yyyy-MM-dd"
              testID="date-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: Kit.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Note (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note"
              testID="note-input"
              onFocus={handleFocusLoanField}
              style={{ borderWidth: 1, borderColor: Kit.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          {errors.length > 0 && (
            <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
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
              style={{ backgroundColor: Kit.green, borderRadius: 8, padding: 14, alignItems: 'center' }}
            >
              <Text style={{ color: Kit.white, fontSize: 16, fontWeight: '700' }}>Add Loan</Text>
            </Pressable>
          </View>
        </View>

        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 15, fontWeight: '700' }}>To Pay (borrowed pending)</Text>
        {toPay.length === 0 ? (
          <View style={{ backgroundColor: Kit.white, borderRadius: 12, borderWidth: 1, borderColor: Kit.rule, padding: 16 }}>
            <Text style={{ color: '#6B7280' }}>Nothing to pay</Text>
          </View>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: Kit.rule, overflow: 'hidden' }}>
            {toPay.map((l) => (
              <LoanCard key={l.id} loan={l} onSettle={handleSettle} />
            ))}
          </View>
        )}

        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 15, fontWeight: '700' }}>To Get (lent pending)</Text>
        {toGet.length === 0 ? (
          <View style={{ backgroundColor: Kit.white, borderRadius: 12, borderWidth: 1, borderColor: Kit.rule, padding: 16 }}>
            <Text style={{ color: '#6B7280' }}>Nothing to get</Text>
          </View>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: Kit.rule, overflow: 'hidden' }}>
            {toGet.map((l) => (
              <LoanCard key={l.id} loan={l} onSettle={handleSettle} />
            ))}
          </View>
        )}

        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 15, fontWeight: '700' }}>Settled history</Text>
        {settled.length === 0 ? (
          <View style={{ backgroundColor: Kit.white, borderRadius: 12, borderWidth: 1, borderColor: Kit.rule, padding: 16 }}>
            <Text style={{ color: '#6B7280' }}>No settled loans</Text>
          </View>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: Kit.rule, overflow: 'hidden' }}>
            {settled.map((l) => (
              <LoanCard key={l.id} loan={l} />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
