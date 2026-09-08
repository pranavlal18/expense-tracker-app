import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useExpenses } from '../../context/ExpensesContext';
import { formatINR } from '../../lib/currency';
import { toNoonISO, toTodayLocalKey } from '../../lib/month';
import { splitLoans, validateLoanInput } from '../../lib/loans';
import type { Loan, LoanType } from '../../types/expense';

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
        backgroundColor: '#fff',
        padding: 12,
        borderBottomWidth: 1,
        borderColor: '#E5E7EB',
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
            style={{ marginTop: 6, backgroundColor: '#10B8A0', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}
          >
            <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>Settle</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export default function LoansScreen() {
  const { loans, addLoan, settleLoan } = useExpenses();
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
    <ScrollView style={{ flex: 1, backgroundColor: '#F2F4F7' }}>
      <View style={{ padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', overflow: 'hidden' }}>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
            <Text style={{ fontSize: 15, fontWeight: '700' }}>Add loan</Text>
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Person</Text>
            <TextInput
              value={person}
              onChangeText={setPerson}
              placeholder="Name"
              testID="person-input"
              style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Amount (₹)</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0"
              keyboardType="numeric"
              testID="amount-input"
              style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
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
                      borderColor: selected ? '#10B8A0' : '#E5E7EB',
                      backgroundColor: selected ? '#10B8A0' : '#fff',
                    }}
                  >
                    <Text style={{ color: selected ? '#fff' : '#111827', fontSize: 13, fontWeight: '600' }}>
                      {t === 'lent' ? 'Lent (To Get)' : 'Borrowed (To Pay)'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Date (yyyy-MM-dd)</Text>
            <TextInput
              value={date}
              onChangeText={setDate}
              placeholder="yyyy-MM-dd"
              testID="date-input"
              style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Note (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note"
              testID="note-input"
              style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16 }}
            />
          </View>
          {errors.length > 0 && (
            <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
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
              style={{ backgroundColor: '#10B8A0', borderRadius: 8, padding: 14, alignItems: 'center' }}
            >
              <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>Add Loan</Text>
            </Pressable>
          </View>
        </View>

        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 15, fontWeight: '700' }}>To Pay (borrowed pending)</Text>
        {toPay.length === 0 ? (
          <View style={{ backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', padding: 16 }}>
            <Text style={{ color: '#6B7280' }}>Nothing to pay</Text>
          </View>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', overflow: 'hidden' }}>
            {toPay.map((l) => (
              <LoanCard key={l.id} loan={l} onSettle={handleSettle} />
            ))}
          </View>
        )}

        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 15, fontWeight: '700' }}>To Get (lent pending)</Text>
        {toGet.length === 0 ? (
          <View style={{ backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', padding: 16 }}>
            <Text style={{ color: '#6B7280' }}>Nothing to get</Text>
          </View>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', overflow: 'hidden' }}>
            {toGet.map((l) => (
              <LoanCard key={l.id} loan={l} onSettle={handleSettle} />
            ))}
          </View>
        )}

        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 15, fontWeight: '700' }}>Settled history</Text>
        {settled.length === 0 ? (
          <View style={{ backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', padding: 16 }}>
            <Text style={{ color: '#6B7280' }}>No settled loans</Text>
          </View>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', overflow: 'hidden' }}>
            {settled.map((l) => (
              <LoanCard key={l.id} loan={l} />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
