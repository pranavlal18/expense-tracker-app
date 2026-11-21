import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, Switch, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Expense, Person } from '../types/expense';
import { dayInputFromISO } from '../lib/month';
import { validateExpenseInput } from '../lib/expenseValidation';
import type { ExpenseFormInput } from '../lib/expenseValidation';
import { loadPeople } from '../lib/people';
import { minorUnits } from '../lib/expenses';
import { buildEqualSplitParticipants } from '../lib/ledger';
import { Kit } from '@/constants/KitTheme';

export { validateExpenseInput };
export type { ExpenseFormInput };

export type SplitConfig =
  | { method: 'equal'; participantPersonIds: string[] }
  | { method: 'custom'; allocations: { participantId: string | 'self'; shareMinor: number }[] };

export type ExpenseFormValue = {
  amount: number;
  category: string;
  date: string;
  note: string;
  splitConfig?: SplitConfig;
};

export type ExpenseFormHighlight = 'amount' | 'date';

export type ExpenseFormProps = {
  initial?: Partial<Expense>;
  initialSplitConfig?: SplitConfig;
  categories: string[];
  onSubmit(v: ExpenseFormValue): void;
  submitLabel: string;
  onAddCategory?: (name: string) => Promise<boolean>;
  highlight?: ExpenseFormHighlight[];
  scrollViewRef?: React.RefObject<ScrollView | null>;
};

export function ExpenseForm({
  initial,
  initialSplitConfig,
  categories,
  onSubmit,
  submitLabel,
  onAddCategory,
  highlight,
  scrollViewRef,
}: ExpenseFormProps) {
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [date, setDate] = useState(() => dayInputFromISO(initial?.date));
  const [note, setNote] = useState(initial?.note ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [newCatError, setNewCatError] = useState('');

  // Field position registry for auto-scrolling focused inputs into view
  const fieldPositions = useRef<Record<string, number>>({});

  const handleFocusField = (fieldKey: string) => {
    const y = fieldPositions.current[fieldKey];
    if (typeof y === 'number' && scrollViewRef?.current) {
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({
          y: Math.max(0, y - 30),
          animated: true,
        });
      }, 100);
    }
  };

  // Split state
  const [isSplit, setIsSplit] = useState(Boolean(initialSplitConfig));
  const [splitMethod, setSplitMethod] = useState<'equal' | 'custom'>(
    initialSplitConfig?.method || 'equal'
  );
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>(() => {
    if (!initialSplitConfig) return [];
    if (initialSplitConfig.method === 'equal') {
      return initialSplitConfig.participantPersonIds;
    }
    return initialSplitConfig.allocations
      .filter((a) => a.participantId !== 'self')
      .map((a) => a.participantId);
  });

  const [customShares, setCustomShares] = useState<Record<string, string>>(() => {
    if (initialSplitConfig && initialSplitConfig.method === 'custom') {
      const init: Record<string, string> = {};
      for (const a of initialSplitConfig.allocations) {
        init[a.participantId] = (a.shareMinor / 100).toString();
      }
      return init;
    }
    return {};
  });

  const [people, setPeople] = useState<Person[]>([]);
  const [personSearchQuery, setPersonSearchQuery] = useState('');

  useEffect(() => {
    loadPeople()
      .then((res) => {
        setPeople(res.filter((p) => !p.isArchived));
      })
      .catch(() => {});
  }, []);

  const handleAddCategory = async () => {
    if (!onAddCategory) return;
    const ok = await onAddCategory(newCat);
    if (ok) {
      setCategory(newCat.trim());
      setNewCat('');
      setNewCatError('');
      setShowNewCat(false);
    } else {
      setNewCatError('Name is empty, too long (max 30), or already exists');
    }
  };

  const parsedAmount = Number(amount);
  const totalMinor = Number.isFinite(parsedAmount) && parsedAmount > 0 ? minorUnits(parsedAmount) : 0;

  // Equal split live calculation
  const equalSplitDetails = useMemo(() => {
    if (totalMinor <= 0 || selectedPersonIds.length === 0) return null;
    try {
      const parts = buildEqualSplitParticipants(totalMinor, selectedPersonIds, 'self');
      const selfPart = parts.find((p) => p.type === 'self');
      const peerPart = parts.find((p) => p.type === 'person');
      const totalCount = selectedPersonIds.length + 1;
      const baseShare = Math.floor(totalMinor / totalCount);
      const remainder = totalMinor % totalCount;
      return {
        peerShareRupees: ((peerPart?.shareMinor ?? baseShare) / 100).toFixed(2),
        selfShareRupees: ((selfPart?.shareMinor ?? baseShare + remainder) / 100).toFixed(2),
        remainderPaise: remainder,
      };
    } catch {
      return null;
    }
  }, [totalMinor, selectedPersonIds]);

  // Custom split live calculation
  const customAllocatedMinor = useMemo(() => {
    let sum = 0;
    const selfVal = parseFloat(customShares['self'] || '0');
    if (!isNaN(selfVal) && selfVal > 0) {
      sum += Math.round(selfVal * 100);
    }
    for (const pId of selectedPersonIds) {
      const val = parseFloat(customShares[pId] || '0');
      if (!isNaN(val) && val > 0) {
        sum += Math.round(val * 100);
      }
    }
    return sum;
  }, [customShares, selectedPersonIds]);

  const customRemainingMinor = totalMinor - customAllocatedMinor;

  const togglePersonSelection = (personId: string) => {
    setSelectedPersonIds((prev) => {
      const isSelected = prev.includes(personId);
      if (isSelected) {
        setCustomShares((shares) => {
          const copy = { ...shares };
          delete copy[personId];
          return copy;
        });
        return prev.filter((id) => id !== personId);
      } else {
        return [...prev, personId];
      }
    });
  };

  const filteredDirectoryPeople = useMemo(() => {
    const q = personSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return people.filter((p) => {
      const matchName = p.name.toLowerCase().includes(q);
      const matchPhone = p.phoneNumbers?.some(
        (pn) =>
          (pn.raw && pn.raw.toLowerCase().includes(q)) ||
          (pn.normalized && pn.normalized.toLowerCase().includes(q))
      );
      return matchName || matchPhone;
    });
  }, [people, personSearchQuery]);

  const unselectedPeople = useMemo(() => {
    return people.filter((p) => !selectedPersonIds.includes(p.id));
  }, [people, selectedPersonIds]);

  const handleSubmit = () => {
    const parsed = Number(amount);
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T12:00:00.000Z` : date;
    const errs = validateExpenseInput({ amount: parsed, category, date: isoDate, note });

    if (isSplit) {
      if (selectedPersonIds.length === 0) {
        errs.push('Select at least one person to split this expense with.');
      }

      if (splitMethod === 'custom') {
        if (customRemainingMinor !== 0) {
          errs.push(
            `Custom allocations sum (₹${(customAllocatedMinor / 100).toFixed(2)}) must equal total bill (₹${(totalMinor / 100).toFixed(2)}). Difference: ₹${(Math.abs(customRemainingMinor) / 100).toFixed(2)}`
          );
        }

        // Validate each participant share is non-negative
        const selfShareNum = parseFloat(customShares['self'] || '0');
        if (isNaN(selfShareNum) || selfShareNum < 0) {
          errs.push('Your share must be a valid non-negative number.');
        }

        for (const pId of selectedPersonIds) {
          const val = parseFloat(customShares[pId] || '0');
          if (isNaN(val) || val < 0) {
            const p = people.find((x) => x.id === pId);
            errs.push(`Share for ${p?.name || 'participant'} must be a valid non-negative number.`);
          }
        }
      }
    }

    setErrors(errs);
    if (errs.length === 0) {
      let splitConfig: SplitConfig | undefined = undefined;
      if (isSplit) {
        if (splitMethod === 'equal') {
          splitConfig = {
            method: 'equal',
            participantPersonIds: selectedPersonIds,
          };
        } else {
          const allocations: { participantId: string | 'self'; shareMinor: number }[] = [
            {
              participantId: 'self',
              shareMinor: Math.round(parseFloat(customShares['self'] || '0') * 100),
            },
            ...selectedPersonIds.map((pId) => ({
              participantId: pId,
              shareMinor: Math.round(parseFloat(customShares[pId] || '0') * 100),
            })),
          ];
          splitConfig = {
            method: 'custom',
            allocations,
          };
        }
      }

      onSubmit({
        amount: parsed,
        category: category.trim(),
        date: isoDate,
        note,
        splitConfig,
      });
    }
  };

  const lowHint = (field: ExpenseFormHighlight) =>
    highlight?.includes(field) ? (
      <Text style={{ color: '#B45309', fontSize: 12, marginTop: 6 }}>
        Low confidence — please double-check
      </Text>
    ) : null;

  return (
    <View
      style={{
        backgroundColor: Kit.white,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Kit.rule,
        overflow: 'hidden',
      }}
    >
      {/* Amount Input */}
      <View
        onLayout={(e) => {
          fieldPositions.current['amount'] = e.nativeEvent.layout.y;
        }}
        style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}
      >
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>
          Amount (₹)
        </Text>
        <TextInput
          value={amount}
          onChangeText={setAmount}
          placeholder="0"
          keyboardType="numeric"
          testID="amount-input"
          onFocus={() => handleFocusField('amount')}
          style={{ borderWidth: 1, borderColor: Kit.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
        />
        {lowHint('amount')}
      </View>

      {/* Category Picker */}
      <View
        onLayout={(e) => {
          fieldPositions.current['category'] = e.nativeEvent.layout.y;
        }}
        style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}
      >
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>
          Category
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {categories.map((c) => {
            const selected = c === category;
            return (
              <Pressable
                key={c}
                onPress={() => setCategory(c)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: selected ? Kit.green : Kit.rule,
                  backgroundColor: selected ? Kit.green : Kit.white,
                }}
              >
                <Text
                  style={{
                    color: selected ? Kit.white : '#111827',
                    fontSize: 13,
                    fontWeight: '600',
                  }}
                >
                  {c}
                </Text>
              </Pressable>
            );
          })}
          {onAddCategory && !showNewCat && (
            <Pressable
              onPress={() => setShowNewCat(true)}
              testID="new-category-toggle"
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 16,
                borderWidth: 1,
                borderStyle: 'dashed',
                borderColor: '#9CA3AF',
              }}
            >
              <Text style={{ color: '#374151', fontSize: 13, fontWeight: '600' }}>+ New</Text>
            </Pressable>
          )}
        </View>
        {onAddCategory && showNewCat && (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <TextInput
              value={newCat}
              onChangeText={(t) => {
                setNewCat(t);
                setNewCatError('');
              }}
              placeholder="Category name"
              maxLength={30}
              testID="new-category-input"
              onFocus={() => handleFocusField('category')}
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: Kit.rule,
                borderRadius: 8,
                padding: 10,
                fontSize: 16,
              }}
            />
            <Pressable
              onPress={handleAddCategory}
              testID="new-category-add"
              style={{
                backgroundColor: Kit.green,
                borderRadius: 8,
                paddingHorizontal: 14,
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: Kit.white, fontWeight: '700' }}>Add</Text>
            </Pressable>
          </View>
        )}
        {newCatError ? (
          <Text style={{ color: '#DC2626', fontSize: 13, marginTop: 6 }}>{newCatError}</Text>
        ) : null}
      </View>

      {/* Date Input */}
      <View
        onLayout={(e) => {
          fieldPositions.current['date'] = e.nativeEvent.layout.y;
        }}
        style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}
      >
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>
          Date (yyyy-MM-dd)
        </Text>
        <TextInput
          value={date}
          onChangeText={setDate}
          placeholder="yyyy-MM-dd"
          testID="date-input"
          onFocus={() => handleFocusField('date')}
          style={{ borderWidth: 1, borderColor: Kit.rule, borderRadius: 8, padding: 10, fontSize: 16 }}
        />
        {lowHint('date')}
      </View>

      {/* Note Input */}
      <View
        onLayout={(e) => {
          fieldPositions.current['note'] = e.nativeEvent.layout.y;
        }}
        style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}
      >
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>
          Note (optional, max 140)
        </Text>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Add a note"
          multiline
          maxLength={140}
          testID="note-input"
          onFocus={() => handleFocusField('note')}
          style={{
            borderWidth: 1,
            borderColor: Kit.rule,
            borderRadius: 8,
            padding: 10,
            fontSize: 16,
            minHeight: 48,
          }}
        />
      </View>

      {/* Split Expense Section */}
      <View
        onLayout={(e) => {
          fieldPositions.current['split'] = e.nativeEvent.layout.y;
        }}
        style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule, backgroundColor: Kit.field }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#111827' }}>Split with others</Text>
            <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 2 }}>
              Paid by You (100% upfront). Track receivables.
            </Text>
          </View>
          <Switch
            value={isSplit}
            onValueChange={setIsSplit}
            testID="split-toggle"
            trackColor={{ false: '#D1D5DB', true: Kit.green }}
          />
        </View>

        {isSplit && (
          <View style={{ marginTop: 16 }}>
            {/* Split Method Selector */}
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: Kit.rule,
                borderRadius: 8,
                padding: 3,
                marginBottom: 16,
              }}
            >
              <Pressable
                onPress={() => setSplitMethod('equal')}
                testID="split-method-equal"
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  alignItems: 'center',
                  backgroundColor: splitMethod === 'equal' ? Kit.white : 'transparent',
                  borderRadius: 6,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: splitMethod === 'equal' ? '700' : '500',
                    color: splitMethod === 'equal' ? '#111827' : '#6B7280',
                  }}
                >
                  Equal Split
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSplitMethod('custom')}
                testID="split-method-custom"
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  alignItems: 'center',
                  backgroundColor: splitMethod === 'custom' ? Kit.white : 'transparent',
                  borderRadius: 6,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: splitMethod === 'custom' ? '700' : '500',
                    color: splitMethod === 'custom' ? '#111827' : '#6B7280',
                  }}
                >
                  Custom Split
                </Text>
              </Pressable>
            </View>

            {/* Selected Participants Section */}
            <View style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>
                Selected Participants ({selectedPersonIds.length})
              </Text>

              {selectedPersonIds.length === 0 ? (
                <Text style={{ fontSize: 12, color: '#6B7280', fontStyle: 'italic', marginBottom: 4 }}>
                  No participants selected yet. Search below to add from your people directory.
                </Text>
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                  {selectedPersonIds.map((pId) => {
                    const p = people.find((x) => x.id === pId);
                    return (
                      <Pressable
                        key={pId}
                        onPress={() => togglePersonSelection(pId)}
                        testID={`person-chip-${pId}`}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 16,
                          borderWidth: 1,
                          borderColor: Kit.green,
                          backgroundColor: '#E6F4F1',
                          gap: 6,
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '600', color: '#0D9488' }}>
                          ✓ {p?.name || 'Participant'}
                        </Text>
                        <Ionicons name="close" size={14} color="#0D9488" />
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>

            {/* People Directory Search */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: Kit.field,
                borderWidth: 1,
                borderColor: '#D1D5DB',
                borderRadius: 8,
                paddingHorizontal: 10,
                marginBottom: 8,
              }}
            >
              <Ionicons name="search-outline" size={16} color="#6B7280" style={{ marginRight: 6 }} />
              <TextInput
                value={personSearchQuery}
                onChangeText={setPersonSearchQuery}
                placeholder="Search person by name or phone..."
                placeholderTextColor="#9CA3AF"
                testID="split-person-search-input"
                onFocus={() => handleFocusField('split')}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  fontSize: 14,
                  color: '#111827',
                }}
              />
              {personSearchQuery.length > 0 && (
                <Pressable
                  onPress={() => setPersonSearchQuery('')}
                  testID="split-person-search-clear"
                  hitSlop={8}
                  style={{ padding: 4 }}
                >
                  <Ionicons name="close-circle" size={16} color="#9CA3AF" />
                </Pressable>
              )}
            </View>

            {/* Search Results (when searching) */}
            {personSearchQuery.trim().length > 0 ? (
              <View
                testID="split-person-search-results"
                style={{
                  backgroundColor: Kit.white,
                  borderWidth: 1,
                  borderColor: Kit.rule,
                  borderRadius: 8,
                  marginBottom: 12,
                  maxHeight: 180,
                  overflow: 'hidden',
                }}
              >
                {filteredDirectoryPeople.length === 0 ? (
                  <View style={{ padding: 12, alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: '#6B7280', textAlign: 'center' }}>
                      No person found in directory matching "{personSearchQuery.trim()}".
                    </Text>
                    <Text style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2, textAlign: 'center' }}>
                      Make sure the person is added in the People directory.
                    </Text>
                  </View>
                ) : (
                  <ScrollView nestedScrollEnabled showsVerticalScrollIndicator style={{ maxHeight: 180 }}>
                    {filteredDirectoryPeople.map((p) => {
                      const isSelected = selectedPersonIds.includes(p.id);
                      const primaryPhone = p.phoneNumbers?.[0]?.raw;
                      return (
                        <Pressable
                          key={p.id}
                          onPress={() => togglePersonSelection(p.id)}
                          testID={`search-result-person-${p.id}`}
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                            borderBottomWidth: 1,
                            borderBottomColor: '#F3F4F6',
                            backgroundColor: isSelected ? '#F0FDF4' : Kit.white,
                          }}
                        >
                          <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={{ fontSize: 14, fontWeight: '600', color: '#111827' }}>
                              {p.name}
                            </Text>
                            {primaryPhone && (
                              <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 1 }}>
                                {primaryPhone}
                              </Text>
                            )}
                          </View>
                          <View
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 12,
                              backgroundColor: isSelected ? Kit.green : '#F3F4F6',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '600',
                                color: isSelected ? Kit.white : '#374151',
                              }}
                            >
                              {isSelected ? '✓ In Split' : '+ Add'}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            ) : people.length === 0 ? (
              <Text style={{ fontSize: 13, color: '#6B7280', fontStyle: 'italic', marginBottom: 12 }}>
                No active people found in directory. Add people in the People tab to select them here.
              </Text>
            ) : unselectedPeople.length > 0 ? (
              /* Quick Suggestions when not searching */
              <View style={{ marginBottom: 12 }}>
                <Text style={{ fontSize: 12, fontWeight: '500', color: '#6B7280', marginBottom: 6 }}>
                  Quick add from directory:
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {unselectedPeople.slice(0, 5).map((p) => (
                    <Pressable
                      key={p.id}
                      onPress={() => togglePersonSelection(p.id)}
                      testID={`person-chip-${p.id}`}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 16,
                        borderWidth: 1,
                        borderColor: '#D1D5DB',
                        backgroundColor: Kit.white,
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '500', color: '#374151' }}>
                        + {p.name}
                      </Text>
                    </Pressable>
                  ))}
                  {unselectedPeople.length > 5 && (
                    <View style={{ paddingHorizontal: 6, paddingVertical: 6, justifyContent: 'center' }}>
                      <Text style={{ fontSize: 11, color: '#9CA3AF', fontStyle: 'italic' }}>
                        +{unselectedPeople.length - 5} more (search above)
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            ) : null}

            {/* Equal Split Summary */}
            {splitMethod === 'equal' && equalSplitDetails && (
              <View
                testID="equal-split-summary"
                style={{
                  backgroundColor: Kit.white,
                  padding: 12,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: Kit.rule,
                }}
              >
                <Text style={{ fontSize: 13, color: '#374151', marginBottom: 4 }}>
                  <Text style={{ fontWeight: '700' }}>Each peer owes:</Text> ₹{equalSplitDetails.peerShareRupees}
                </Text>
                <Text style={{ fontSize: 13, color: '#374151' }}>
                  <Text style={{ fontWeight: '700' }}>Your share (Payer):</Text> ₹{equalSplitDetails.selfShareRupees}
                  {equalSplitDetails.remainderPaise > 0 && (
                    <Text style={{ fontSize: 11, color: '#6B7280' }}>
                      {' '}
                      (includes +₹{(equalSplitDetails.remainderPaise / 100).toFixed(2)} payer remainder)
                    </Text>
                  )}
                </Text>
              </View>
            )}

            {/* Custom Split Inputs */}
            {splitMethod === 'custom' && (
              <View testID="custom-split-section" style={{ gap: 8 }}>
                {/* You (User) Share */}
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    backgroundColor: Kit.white,
                    padding: 10,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: Kit.rule,
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#111827' }}>You (Your Share)</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ fontSize: 14, color: '#6B7280', marginRight: 4 }}>₹</Text>
                    <TextInput
                      value={customShares['self'] || ''}
                      onChangeText={(val) => setCustomShares((prev) => ({ ...prev, self: val }))}
                      placeholder="0"
                      keyboardType="numeric"
                      testID="custom-share-self"
                      onFocus={() => handleFocusField('split')}
                      style={{
                        borderWidth: 1,
                        borderColor: '#D1D5DB',
                        borderRadius: 6,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        width: 90,
                        textAlign: 'right',
                        fontSize: 14,
                      }}
                    />
                  </View>
                </View>

                {/* Peer Participants Shares */}
                {selectedPersonIds.map((pId) => {
                  const p = people.find((x) => x.id === pId);
                  return (
                    <View
                      key={pId}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        backgroundColor: Kit.white,
                        padding: 10,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: Kit.rule,
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: '500', color: '#374151' }}>
                        {p?.name || 'Participant'}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={{ fontSize: 14, color: '#6B7280', marginRight: 4 }}>₹</Text>
                        <TextInput
                          value={customShares[pId] || ''}
                          onChangeText={(val) => setCustomShares((prev) => ({ ...prev, [pId]: val }))}
                          placeholder="0"
                          keyboardType="numeric"
                          testID={`custom-share-${pId}`}
                          onFocus={() => handleFocusField('split')}
                          style={{
                            borderWidth: 1,
                            borderColor: '#D1D5DB',
                            borderRadius: 6,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            width: 90,
                            textAlign: 'right',
                            fontSize: 14,
                          }}
                        />
                      </View>
                    </View>
                  );
                })}

                {/* Custom Split Live Status */}
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    padding: 8,
                    borderRadius: 6,
                    backgroundColor: customRemainingMinor === 0 ? '#ECFDF5' : '#FEF2F2',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: customRemainingMinor === 0 ? '#065F46' : '#991B1B',
                    }}
                  >
                    Allocated: ₹{(customAllocatedMinor / 100).toFixed(2)} / ₹{(totalMinor / 100).toFixed(2)}
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: customRemainingMinor === 0 ? '#065F46' : '#991B1B',
                    }}
                  >
                    {customRemainingMinor === 0
                      ? '✓ Exact match'
                      : customRemainingMinor > 0
                      ? `₹${(customRemainingMinor / 100).toFixed(2)} remaining`
                      : `Over by ₹${(Math.abs(customRemainingMinor) / 100).toFixed(2)}`}
                  </Text>
                </View>
              </View>
            )}
          </View>
        )}
      </View>

      {/* Errors display */}
      {errors.length > 0 && (
        <View style={{ padding: 16, borderBottomWidth: 1, borderColor: Kit.rule }}>
          {errors.map((e) => (
            <Text key={e} style={{ color: '#DC2626', fontSize: 13, marginBottom: 4 }}>
              {e}
            </Text>
          ))}
        </View>
      )}

      {/* Submit Button */}
      <View style={{ padding: 16 }}>
        <Pressable
          onPress={handleSubmit}
          testID="expense-form-submit"
          style={{
            backgroundColor: Kit.green,
            borderRadius: 8,
            padding: 14,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: Kit.white, fontSize: 16, fontWeight: '700' }}>{submitLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
