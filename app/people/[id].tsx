import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { archivePerson, unarchivePerson, findPersonById, deduplicatePhoneNumbers } from '../../lib/people';
import { useExpenses } from '../../context/ExpensesContext';
import { formatINR } from '../../lib/currency';
import { toNoonISO, toTodayLocalKey } from '../../lib/month';
import { calculateNetBalance, compareLedgerEntriesChronological } from '../../lib/ledger';
import { rupees, minorUnits } from '../../lib/expenses';
import {
  generateStatementData,
  generateAndShareStatementPDF,
  type StatementData,
} from '../../lib/statementService';
import type { Loan, Person } from '../../types/expense';
import type { CounterpartyRef, LedgerEntry, SettlementDirection } from '../../types/ledger';
import { useKit } from '@/context/ThemeContext';
import { themes, type KitTokens } from '@/constants/Themes';

let TEAL = '#00C4A0';
const RED = '#EF4444';
const GREY = themes.light.sub;
const LIGHT_BG = themes.light.field;

export default function PersonDetailsScreen() {
  const { tokens: t } = useKit();
  TEAL = t.green;
  styles = makeStyles(t);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { expenses, loans, settleLoan, financialState, recordSettlement } = useExpenses();
  const [person, setPerson] = useState<Person | null>(null);
  const [loading, setLoading] = useState(true);

  // Deduplicate phone numbers for rendering
  const uniquePhones = useMemo(
    () => (person?.phoneNumbers ? deduplicatePhoneNumbers(person.phoneNumbers) : []),
    [person?.phoneNumbers]
  );

  // Settlement Modal State
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleDirection, setSettleDirection] = useState<SettlementDirection>('received');
  const [settleDate, setSettleDate] = useState(() => toTodayLocalKey());
  const [settleNote, setSettleNote] = useState('');
  const [isSubmittingSettle, setIsSubmittingSettle] = useState(false);

  // Statement Preview Modal State
  const [showStatementModal, setShowStatementModal] = useState(false);
  const [statementData, setStatementData] = useState<StatementData | null>(null);
  const [isSharingPdf, setIsSharingPdf] = useState(false);

  const handleOpenStatement = () => {
    if (!person) return;
    const data = generateStatementData({
      person,
      expenses,
      loans,
      financialState,
    });
    setStatementData(data);
    setShowStatementModal(true);
  };

  const handleShareStatement = async () => {
    if (!statementData) return;
    try {
      setIsSharingPdf(true);
      await generateAndShareStatementPDF(statementData);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to generate or share statement PDF');
    } finally {
      setIsSharingPdf(false);
    }
  };

  const fetchPerson = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      const found = await findPersonById(id);
      setPerson(found || null);
    } catch (err) {
      console.error('Failed to load person details:', err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchPerson();
  }, [fetchPerson]);

  // Unified signed ledger calculations
  const personRef = useMemo<CounterpartyRef | null>(() => {
    return id ? { type: 'person', personId: id } : null;
  }, [id]);

  const netMinor = useMemo(() => {
    if (!personRef) return 0;
    return calculateNetBalance(financialState.ledgerEntries, personRef);
  }, [financialState.ledgerEntries, personRef]);
  const netRupees = rupees(netMinor);

  // All ledger entries for this person, sorted chronologically
  const personEntries = useMemo(() => {
    if (!id) return [];
    const entries = financialState.ledgerEntries.filter(
      (e) => e.counterparty.type === 'person' && e.counterparty.personId === id
    );
    return [...entries].sort((a, b) => compareLedgerEntriesChronological(b, a));
  }, [financialState.ledgerEntries, id]);

  // Legacy loans associated with this person
  const personLoans = person
    ? loans.filter((l) => l.person.trim().toLowerCase() === person.name.trim().toLowerCase())
    : [];

  const pendingLoans = personLoans.filter((l) => l.status === 'pending');
  const settledLoans = personLoans.filter((l) => l.status === 'settled');

  const lentTotal = pendingLoans
    .filter((l) => l.type === 'lent')
    .reduce((sum, l) => sum + l.amount, 0);

  const borrowedTotal = pendingLoans
    .filter((l) => l.type === 'borrowed')
    .reduce((sum, l) => sum + l.amount, 0);

  const netBalance = lentTotal - borrowedTotal;

  // Handle Call
  const handleCall = (rawPhone: string) => {
    const clean = rawPhone.replace(/[^\d+]/g, '');
    Linking.openURL(`tel:${clean}`).catch(() => {
      Alert.alert('Error', 'Unable to initiate phone call.');
    });
  };

  // Handle SMS
  const handleSMS = (rawPhone: string) => {
    const clean = rawPhone.replace(/[^\d+]/g, '');
    Linking.openURL(`sms:${clean}`).catch(() => {
      Alert.alert('Error', 'Unable to open SMS application.');
    });
  };

  // Handle Settle Loan
  const handleSettle = (loan: Loan) => {
    const settledISO = toNoonISO(toTodayLocalKey());
    const message =
      loan.type === 'borrowed'
        ? `Settling will add a Loan Repayment expense in the current month.`
        : 'Settling will mark the loan as completed.';

    Alert.alert('Settle Loan?', `${loan.person} • ${formatINR(loan.amount)}\n${message}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Settle',
        onPress: async () => {
          await settleLoan(loan.id, settledISO);
        },
      },
    ]);
  };

  // Handle Archive Person
  const handleArchive = () => {
    if (!person) return;
    Alert.alert(
      'Archive Person',
      `Are you sure you want to archive "${person.name}"? Historical transactions will remain preserved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: async () => {
            try {
              await archivePerson(person.id);
              router.back();
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Failed to archive person');
            }
          },
        },
      ]
    );
  };

  const openSettleModal = () => {
    setSettleDirection(netMinor > 0 ? 'received' : 'sent');
    setSettleAmount(netMinor !== 0 ? String(Math.abs(netRupees)) : '');
    setSettleDate(toTodayLocalKey());
    setSettleNote('');
    setShowSettleModal(true);
  };

  const handleRecordSettlement = async () => {
    const num = Number(settleAmount);
    if (!Number.isFinite(num) || num <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid positive settlement amount.');
      return;
    }
    const minor = minorUnits(num);
    const isoDate = toNoonISO(settleDate);

    try {
      setIsSubmittingSettle(true);
      const res = await recordSettlement({
        counterparty: { type: 'person', personId: id! },
        amountMinor: minor,
        direction: settleDirection,
        date: isoDate,
        note: settleNote.trim() || undefined,
        allocations: [
          {
            sourceType: 'general_net',
            sourceId: 'general_net',
            allocatedAmountMinor: minor,
          },
        ],
      });

      if (!res.success) {
        Alert.alert('Error', res.error || 'Failed to record settlement.');
      } else {
        setShowSettleModal(false);
        setSettleAmount('');
        setSettleNote('');
        setSettleDate(toTodayLocalKey());
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to record settlement.');
    } finally {
      setIsSubmittingSettle(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={TEAL} />
      </View>
    );
  }

  if (!person) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="alert-circle-outline" size={48} color={GREY} />
        <Text style={styles.notFoundText}>Person not found</Text>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backBtnText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={{ padding: 16 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {/* Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.avatarLarge}>
            <Text style={styles.avatarLargeText}>
              {person.name.slice(0, 1).toUpperCase()}
            </Text>
          </View>
          <Text style={styles.profileName}>{person.name}</Text>
          <View style={styles.badgeRow}>
            <View style={styles.badge}>
              <Ionicons
                name={person.source === 'contacts' ? 'book' : 'person'}
                size={12}
                color={GREY}
                style={{ marginRight: 4 }}
              />
              <Text style={styles.badgeText}>
                {person.source === 'contacts' ? 'From Contacts' : 'Manual Entry'}
              </Text>
            </View>
            <Text style={styles.dateText}>
              Added {person.createdAt.slice(0, 10)}
            </Text>
          </View>

          {/* Phone Numbers */}
          {uniquePhones.length > 0 ? (
            <View style={styles.phoneList}>
              {uniquePhones.map((pn, idx) => (
                <View key={idx} style={styles.phoneRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.phoneRaw}>{pn.raw}</Text>
                    <Text style={styles.phoneLabel}>
                      {pn.label || 'mobile'} • +{pn.normalized}
                    </Text>
                  </View>
                  <View style={styles.phoneActions}>
                    <Pressable
                      style={styles.iconCircle}
                      onPress={() => handleCall(pn.raw)}
                    >
                      <Ionicons name="call" size={16} color={TEAL} />
                    </Pressable>
                    <Pressable
                      style={styles.iconCircle}
                      onPress={() => handleSMS(pn.raw)}
                    >
                      <Ionicons name="chatbubble" size={16} color={TEAL} />
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.noPhoneText}>No phone numbers saved</Text>
          )}
        </View>

        {/* Archived Banner */}
        {person.isArchived && (
          <View style={styles.archivedBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Ionicons name="archive" size={18} color="#7C3AED" style={{ marginRight: 6 }} />
              <Text style={styles.archivedBannerText}>This contact is currently archived</Text>
            </View>
            <Pressable
              style={styles.reactivateBtn}
              onPress={async () => {
                try {
                  await unarchivePerson(person.id);
                  await fetchPerson();
                } catch (err: any) {
                  Alert.alert('Error', err?.message || 'Failed to reactivate person');
                }
              }}
            >
              <Text style={styles.reactivateBtnText}>Reactivate</Text>
            </Pressable>
          </View>
        )}

        {/* Unified Balance Card */}
        <View style={styles.balanceCard}>
          <Text style={styles.cardHeaderTitle}>Outstanding Balance</Text>
          <View style={styles.balanceHeroRow}>
            <Text style={styles.balanceHeroLabel}>Net Balance:</Text>
            <Text
              style={[
                styles.balanceHeroValue,
                { color: netMinor > 0 ? TEAL : netMinor < 0 ? RED : GREY },
              ]}
            >
              {netMinor > 0
                ? `+${formatINR(netRupees)} (Owes you)`
                : netMinor < 0
                ? `-${formatINR(Math.abs(netRupees))} (You owe)`
                : '₹0 (Settled)'}
            </Text>
          </View>

          <View style={styles.balanceBreakdown}>
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>Net Position</Text>
              <Text
                style={[
                  styles.breakdownValue,
                  { color: netMinor > 0 ? TEAL : netMinor < 0 ? RED : GREY },
                ]}
              >
                {netMinor > 0 ? 'Receivable' : netMinor < 0 ? 'Payable' : 'Settled'}
              </Text>
            </View>
            <View style={styles.breakdownDivider} />
            <View style={styles.breakdownItem}>
              <Text style={styles.breakdownLabel}>Ledger Entries</Text>
              <Text style={[styles.breakdownValue, { color: t.ink }]}>
                {personEntries.length} {personEntries.length === 1 ? 'entry' : 'entries'}
              </Text>
            </View>
          </View>

          {/* Actions */}
          <Pressable style={styles.recordSettlementBtn} onPress={openSettleModal}>
            <Ionicons
              name={netMinor > 0 ? 'arrow-down-circle' : 'arrow-up-circle'}
              size={18}
              color="t.surface"
              style={{ marginRight: 6 }}
            />
            <Text style={styles.recordSettlementBtnText}>
              {netMinor > 0
                ? 'Record Repayment Received'
                : netMinor < 0
                ? 'Record Payment Sent'
                : 'Record Cash Settlement'}
            </Text>
          </Pressable>

          <Pressable style={styles.statementBtn} onPress={handleOpenStatement}>
            <Ionicons
              name="document-text-outline"
              size={18}
              color={TEAL}
              style={{ marginRight: 6 }}
            />
            <Text style={styles.statementBtnText}>Generate Statement</Text>
          </Pressable>
        </View>

        {/* Unified Transaction History */}
        <View style={styles.sectionCard}>
          <Text style={styles.cardHeaderTitle}>
            Transaction History ({personEntries.length})
          </Text>
          {personEntries.length === 0 ? (
            <Text style={styles.emptySectionText}>
              No ledger transactions recorded with {person.name}.
            </Text>
          ) : (
            personEntries.map((entry) => {
              const isLoan = entry.eventType === 'loan_opened';
              const isSharedExpense = entry.eventType === 'shared_expense_share';
              const isRepaymentReceived = entry.eventType === 'repayment_received';
              const isRepaymentSent = entry.eventType === 'repayment_sent';
              const isSettlement = isRepaymentReceived || isRepaymentSent;
              const isReversal = entry.eventType === 'reversal';

              let badgeText = 'Obligation';
              let badgeColor = '#2563EB';
              let badgeBg = '#EFF6FF';
              let title = 'Financial Entry';

              if (isLoan) {
                badgeText = 'Loan Obligation';
                title =
                  entry.signedDeltaMinor > 0
                    ? 'Loan Given (Lent)'
                    : 'Loan Taken (Borrowed)';
              } else if (isSharedExpense) {
                badgeText = 'Shared Expense Obligation';
                badgeColor = '#7C3AED';
                badgeBg = '#F5F3FF';
                title = 'Shared Bill Share';
              } else if (isSettlement) {
                badgeText = 'Cash Settlement';
                badgeColor = '#059669';
                badgeBg = '#ECFDF5';
                title = isRepaymentReceived
                  ? 'Repayment Received'
                  : 'Repayment Sent';
              } else if (isReversal) {
                badgeText = 'Adjustment / Reversal';
                badgeColor = '#D97706';
                badgeBg = '#FFFBEB';
                title = 'Correction / Reversal';
              }

              const deltaRupees = rupees(Math.abs(entry.signedDeltaMinor));
              const isPositive = entry.signedDeltaMinor > 0;
              const amountColor = isReversal ? GREY : isPositive ? TEAL : RED;

              return (
                <View key={entry.id} style={styles.ledgerRow}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        marginBottom: 4,
                        flexWrap: 'wrap',
                      }}
                    >
                      <View style={[styles.typeBadge, { backgroundColor: badgeBg }]}>
                        <Text style={[styles.typeBadgeText, { color: badgeColor }]}>
                          {badgeText}
                        </Text>
                      </View>
                      {entry.effectiveDate ? (
                        <Text style={styles.transactionDate}>
                          {entry.effectiveDate.slice(0, 10)}
                        </Text>
                      ) : (
                        <View style={styles.undatedBadge}>
                          <Text style={styles.undatedBadgeText}>Date unknown</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.ledgerTitle}>{title}</Text>
                    {entry.note ? (
                      <Text style={styles.ledgerNote} numberOfLines={2}>
                        {entry.note}
                      </Text>
                    ) : null}
                  </View>

                  <View style={{ alignItems: 'flex-end', justifyContent: 'center' }}>
                    <Text style={[styles.transactionAmount, { color: amountColor }]}>
                      {isPositive ? '+' : '-'}
                      {formatINR(deltaRupees)}
                    </Text>
                    <Text style={styles.deltaSubtext}>
                      {isSettlement
                        ? 'cash repayment'
                        : isPositive
                        ? 'owes you'
                        : 'you owe'}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* Legacy Pending Loans Actions (if any) */}
        {pendingLoans.length > 0 && (
          <View style={styles.sectionCard}>
            <Text style={styles.cardHeaderTitle}>
              Pending Loan Actions ({pendingLoans.length})
            </Text>
            {pendingLoans.map((l) => (
              <View key={l.id} style={styles.transactionRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.transactionType}>
                    {l.type === 'lent' ? 'Lent to them' : 'Borrowed from them'}
                  </Text>
                  <Text style={styles.transactionDate}>
                    {l.dateGiven.slice(0, 10)} {l.note ? `• ${l.note}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={[
                      styles.transactionAmount,
                      { color: l.type === 'lent' ? TEAL : RED },
                    ]}
                  >
                    {formatINR(l.amount)}
                  </Text>
                  <Pressable
                    style={styles.settleBtn}
                    onPress={() => handleSettle(l)}
                  >
                    <Text style={styles.settleBtnText}>Settle</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Archive / Reactivate Action */}
        {person.isArchived ? (
          <Pressable
            style={[styles.archiveBtn, { borderColor: '#C4B5FD', backgroundColor: '#F5F3FF' }]}
            onPress={async () => {
              try {
                await unarchivePerson(person.id);
                await fetchPerson();
              } catch (err: any) {
                Alert.alert('Error', err?.message || 'Failed to reactivate person');
              }
            }}
          >
            <Ionicons name="refresh-outline" size={18} color="#7C3AED" style={{ marginRight: 6 }} />
            <Text style={[styles.archiveBtnText, { color: '#7C3AED' }]}>Reactivate Contact</Text>
          </Pressable>
        ) : (
          <Pressable style={styles.archiveBtn} onPress={handleArchive}>
            <Ionicons name="archive-outline" size={18} color={RED} style={{ marginRight: 6 }} />
            <Text style={styles.archiveBtnText}>Archive Person</Text>
          </Pressable>
        )}
      </ScrollView>

      {/* Settle Modal */}
      <Modal
        visible={showSettleModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSettleModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Record Cash Settlement</Text>
                <Pressable
                  onPress={() => setShowSettleModal(false)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={24} color={GREY} />
                </Pressable>
              </View>

              <Text style={styles.modalSubtitle}>
                Settlement with {person.name}
              </Text>

              {/* Direction Selection */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Direction</Text>
                <View style={styles.directionToggleRow}>
                  <Pressable
                    style={[
                      styles.directionChip,
                      settleDirection === 'received' && styles.directionChipActiveReceived,
                    ]}
                    onPress={() => setSettleDirection('received')}
                  >
                    <Ionicons
                      name="arrow-down-circle"
                      size={16}
                      color={settleDirection === 'received' ? '#059669' : GREY}
                      style={{ marginRight: 4 }}
                    />
                    <Text
                      style={[
                        styles.directionChipText,
                        settleDirection === 'received' && styles.directionChipTextActive,
                      ]}
                    >
                      Received From
                    </Text>
                  </Pressable>

                  <Pressable
                    style={[
                      styles.directionChip,
                      settleDirection === 'sent' && styles.directionChipActiveSent,
                    ]}
                    onPress={() => setSettleDirection('sent')}
                  >
                    <Ionicons
                      name="arrow-up-circle"
                      size={16}
                      color={settleDirection === 'sent' ? '#DC2626' : GREY}
                      style={{ marginRight: 4 }}
                    />
                    <Text
                      style={[
                        styles.directionChipText,
                        settleDirection === 'sent' && styles.directionChipTextActive,
                      ]}
                    >
                      Paid / Sent To
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Amount */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Amount (₹)</Text>
                <TextInput
                  style={styles.textInput}
                  keyboardType="decimal-pad"
                  value={settleAmount}
                  onChangeText={setSettleAmount}
                  placeholder="0.00"
                  placeholderTextColor="t.dim"
                />
              </View>

              {/* Date */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Date (YYYY-MM-DD)</Text>
                <TextInput
                  style={styles.textInput}
                  value={settleDate}
                  onChangeText={setSettleDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor="t.dim"
                />
              </View>

              {/* Note */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Note (Optional)</Text>
                <TextInput
                  style={styles.textInput}
                  value={settleNote}
                  onChangeText={setSettleNote}
                  placeholder="e.g. Paid via UPI"
                  placeholderTextColor="t.dim"
                />
              </View>

              {/* Modal Buttons */}
              <View style={styles.modalBtnRow}>
                <Pressable
                  style={[styles.modalBtn, styles.modalCancelBtn]}
                  onPress={() => setShowSettleModal(false)}
                  disabled={isSubmittingSettle}
                >
                  <Text style={styles.modalCancelBtnText}>Cancel</Text>
                </Pressable>

                <Pressable
                  style={[styles.modalBtn, styles.modalSubmitBtn]}
                  onPress={handleRecordSettlement}
                  disabled={isSubmittingSettle}
                >
                  {isSubmittingSettle ? (
                    <ActivityIndicator size="small" color="t.surface" />
                  ) : (
                    <Text style={styles.modalSubmitBtnText}>Record Settlement</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Statement Preview Modal */}
      <Modal
        visible={showStatementModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowStatementModal(false)}
      >
        <SafeAreaView style={styles.statementModalOverlay}>
          <View style={styles.statementModalCard}>
            <View style={styles.statementModalHeader}>
              <View>
                <Text style={styles.statementHeaderTitle}>Expense Statement</Text>
                <Text style={styles.statementHeaderSubtitle}>
                  For {statementData?.personName}
                </Text>
              </View>
              <Pressable
                onPress={() => setShowStatementModal(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={24} color={GREY} />
              </Pressable>
            </View>

            {statementData && (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingVertical: 8 }}
                showsVerticalScrollIndicator={true}
              >
                {/* Balance Direction Banner */}
                <View
                  style={[
                    styles.statementBanner,
                    {
                      backgroundColor:
                        statementData.balanceDirection === 'RECEIVABLE'
                          ? '#ECFDF5'
                          : statementData.balanceDirection === 'PAYABLE'
                          ? '#FEF2F2'
                          : t.field,
                      borderColor:
                        statementData.balanceDirection === 'RECEIVABLE'
                          ? '#A7F3D0'
                          : statementData.balanceDirection === 'PAYABLE'
                          ? '#FECACA'
                          : t.rule,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.statementBannerBadge,
                        {
                          color:
                            statementData.balanceDirection === 'RECEIVABLE'
                              ? '#065F46'
                              : statementData.balanceDirection === 'PAYABLE'
                              ? '#991B1B'
                              : 't.text',
                        },
                      ]}
                    >
                      {statementData.balanceDirection === 'RECEIVABLE'
                        ? 'RECEIVABLE • They owe you'
                        : statementData.balanceDirection === 'PAYABLE'
                        ? 'PAYABLE • You owe them'
                        : 'SETTLED • All clear'}
                    </Text>
                    <Text style={styles.statementDateText}>
                      Generated on {statementData.generatedDate}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.statementTotalAmount,
                      {
                        color:
                          statementData.balanceDirection === 'RECEIVABLE'
                            ? '#059669'
                            : statementData.balanceDirection === 'PAYABLE'
                            ? '#DC2626'
                            : '#4B5563',
                      },
                    ]}
                  >
                    {formatINR(statementData.totalOutstandingRupees)}
                  </Text>
                </View>

                {/* Items List */}
                <Text style={styles.statementSectionTitle}>
                  Active Outstanding Obligations ({statementData.items.length})
                </Text>

                {statementData.items.length === 0 ? (
                  <View style={styles.statementEmptyBox}>
                    <Ionicons name="checkmark-circle-outline" size={32} color="#059669" />
                    <Text style={styles.statementEmptyText}>
                      No active outstanding obligations. All balances are settled.
                    </Text>
                  </View>
                ) : (
                  statementData.items.map((item, idx) => (
                    <View key={item.id || idx} style={styles.statementItemRow}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={styles.statementItemDesc}>{item.description}</Text>
                        <Text style={styles.statementItemDate}>{item.date}</Text>
                        {item.isPartiallySettled && (
                          <Text style={styles.statementItemPartial}>
                            Partially settled (Original: ₹{item.originalAmountRupees.toLocaleString('en-IN')})
                          </Text>
                        )}
                      </View>
                      <View style={{ alignItems: 'flex-end', justifyContent: 'center' }}>
                        <Text style={styles.statementItemAmount}>
                          ₹{item.amountRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </Text>
                      </View>
                    </View>
                  ))
                )}

                <Text style={styles.statementFooterNote}>
                  Generated for expense reference.
                </Text>
              </ScrollView>
            )}

            {/* Modal Buttons */}
            <View style={styles.modalBtnRow}>
              <Pressable
                style={[styles.modalBtn, styles.modalCancelBtn]}
                onPress={() => setShowStatementModal(false)}
              >
                <Text style={styles.modalCancelBtnText}>Close</Text>
              </Pressable>

              <Pressable
                style={[
                  styles.modalBtn,
                  styles.modalSubmitBtn,
                  isSharingPdf && { opacity: 0.6 },
                ]}
                onPress={handleShareStatement}
                disabled={isSharingPdf}
              >
                {isSharingPdf ? (
                  <ActivityIndicator size="small" color="t.surface" />
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Ionicons
                      name="share-outline"
                      size={18}
                      color="t.surface"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.modalSubmitBtnText}>Share PDF</Text>
                  </View>
                )}
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

let styles = makeStyles(themes.light);

function makeStyles(t: KitTokens) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.ground,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  notFoundText: {
    fontSize: 16,
    color: GREY,
    marginVertical: 12,
  },
  backBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: TEAL,
    borderRadius: 8,
  },
  backBtnText: {
    color: 't.surface',
    fontWeight: '700',
  },
  profileCard: {
    backgroundColor: 't.surface',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: t.rule,
    marginBottom: 16,
  },
  avatarLarge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  avatarLargeText: {
    fontSize: 28,
    fontWeight: '700',
    color: '#0284C7',
  },
  profileName: {
    fontSize: 20,
    fontWeight: '700',
    color: t.ink,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: LIGHT_BG,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 12,
    color: GREY,
  },
  dateText: {
    fontSize: 12,
    color: 't.dim',
  },
  phoneList: {
    width: '100%',
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: t.field,
    paddingTop: 12,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  phoneRaw: {
    fontSize: 15,
    fontWeight: '600',
    color: t.ink,
  },
  phoneLabel: {
    fontSize: 12,
    color: GREY,
    marginTop: 2,
    textTransform: 'capitalize',
  },
  phoneActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#CCFBF1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noPhoneText: {
    fontSize: 13,
    color: 't.dim',
    marginTop: 12,
    fontStyle: 'italic',
  },
  balanceCard: {
    backgroundColor: 't.surface',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: t.rule,
    marginBottom: 16,
  },
  cardHeaderTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: t.ink,
    marginBottom: 12,
  },
  balanceHeroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.field,
  },
  balanceHeroLabel: {
    fontSize: 14,
    color: GREY,
    fontWeight: '600',
  },
  balanceHeroValue: {
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  balanceBreakdown: {
    flexDirection: 'row',
    paddingTop: 12,
  },
  breakdownItem: {
    flex: 1,
    alignItems: 'center',
  },
  breakdownDivider: {
    width: 1,
    backgroundColor: t.rule,
  },
  breakdownLabel: {
    fontSize: 12,
    color: GREY,
    marginBottom: 4,
  },
  breakdownValue: {
    fontSize: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  sectionCard: {
    backgroundColor: 't.surface',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: t.rule,
    marginBottom: 16,
  },
  emptySectionText: {
    fontSize: 13,
    color: GREY,
    fontStyle: 'italic',
  },
  transactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: t.field,
  },
  transactionType: {
    fontSize: 14,
    fontWeight: '600',
    color: t.ink,
  },
  transactionDate: {
    fontSize: 12,
    color: GREY,
    marginTop: 2,
  },
  transactionAmount: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  settleBtn: {
    marginTop: 4,
    backgroundColor: TEAL,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  settleBtnText: {
    color: 't.surface',
    fontSize: 12,
    fontWeight: '700',
  },
  archiveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
    marginBottom: 32,
  },
  archiveBtnText: {
    color: RED,
    fontWeight: '700',
    fontSize: 14,
  },
  archivedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  archivedBannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#7C3AED',
  },
  reactivateBtn: {
    backgroundColor: '#7C3AED',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  reactivateBtnText: {
    color: 't.surface',
    fontSize: 12,
    fontWeight: '700',
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.field,
  },
  ledgerTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: t.ink,
    marginTop: 2,
  },
  ledgerNote: {
    fontSize: 12,
    color: GREY,
    marginTop: 2,
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  undatedBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  undatedBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#B45309',
  },
  deltaSubtext: {
    fontSize: 11,
    color: GREY,
    marginTop: 2,
  },
  recordSettlementBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: TEAL,
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 14,
  },
  recordSettlementBtnText: {
    color: 't.surface',
    fontWeight: '700',
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: 't.surface',
    borderRadius: 16,
    padding: 20,
    width: '100%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: t.ink,
  },
  modalSubtitle: {
    fontSize: 13,
    color: GREY,
    marginBottom: 16,
  },
  inputGroup: {
    marginBottom: 14,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: 't.text',
    marginBottom: 6,
  },
  directionToggleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  directionChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: t.rule,
    backgroundColor: t.ground,
  },
  directionChipActiveReceived: {
    borderColor: t.green,
    backgroundColor: '#ECFDF5',
  },
  directionChipActiveSent: {
    borderColor: '#EF4444',
    backgroundColor: '#FEF2F2',
  },
  directionChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: GREY,
  },
  directionChipTextActive: {
    color: t.ink,
    fontWeight: '700',
  },
  textInput: {
    backgroundColor: t.ground,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: t.ink,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtn: {
    backgroundColor: t.field,
  },
  modalCancelBtnText: {
    color: GREY,
    fontWeight: '600',
    fontSize: 14,
  },
  modalSubmitBtn: {
    backgroundColor: TEAL,
  },
  modalSubmitBtnText: {
    color: 't.surface',
    fontWeight: '700',
    fontSize: 14,
  },
  statementBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 't.surface',
    borderWidth: 1,
    borderColor: TEAL,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 10,
  },
  statementBtnText: {
    color: TEAL,
    fontSize: 15,
    fontWeight: '700',
  },
  statementModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  statementModalCard: {
    backgroundColor: 't.surface',
    borderRadius: 16,
    padding: 20,
    maxHeight: '90%',
    flex: 1,
  },
  statementModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: t.rule,
    marginBottom: 12,
  },
  statementHeaderTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: t.ink,
  },
  statementHeaderSubtitle: {
    fontSize: 13,
    color: GREY,
    marginTop: 2,
  },
  statementBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 16,
  },
  statementBannerBadge: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  statementDateText: {
    fontSize: 12,
    color: GREY,
    marginTop: 2,
  },
  statementTotalAmount: {
    fontSize: 22,
    fontWeight: '800',
  },
  statementSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: 't.text',
    marginBottom: 10,
  },
  statementItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: t.field,
  },
  statementItemDesc: {
    fontSize: 14,
    fontWeight: '600',
    color: t.ink,
  },
  statementItemDate: {
    fontSize: 12,
    color: GREY,
    marginTop: 2,
  },
  statementItemPartial: {
    fontSize: 11,
    color: '#059669',
    marginTop: 2,
  },
  statementItemAmount: {
    fontSize: 14,
    fontWeight: '700',
    color: t.ink,
  },
  statementEmptyBox: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  statementEmptyText: {
    fontSize: 14,
    color: GREY,
    textAlign: 'center',
  },
  statementFooterNote: {
    textAlign: 'center',
    fontSize: 12,
    color: 't.dim',
    marginTop: 20,
    marginBottom: 8,
  },
  });
}
