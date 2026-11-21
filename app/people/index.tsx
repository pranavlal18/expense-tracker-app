import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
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
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Contacts from 'expo-contacts/legacy';
import { addPerson, deduplicatePhoneNumbers, getPeople, normalizePhone, unarchivePerson } from '../../lib/people';
import { useExpenses } from '../../context/ExpensesContext';
import { formatINR } from '../../lib/currency';
import { calculateNetBalance } from '../../lib/ledger';
import { rupees } from '../../lib/expenses';
import type { Person } from '../../types/expense';
import type { CounterpartyRef, LoanCounterpartyMapping } from '../../types/ledger';
import { useKit } from '@/context/ThemeContext';
import { themes, type KitTokens } from '@/constants/Themes';

let TEAL = '#00C4A0';
const RED = '#EF4444';
const GREY = themes.light.sub;
const LIGHT_BG = themes.light.field;

interface DeviceContactItem {
  id?: string;
  name?: string;
  phoneNumbers?: { number?: string; label?: string }[];
}

export default function PeopleScreen() {
  const { tokens: t } = useKit();
  TEAL = t.green;
  styles = makeStyles(t);
  const { loans, financialState, confirmLoanMapping } = useExpenses();
  const [people, setPeople] = useState<Person[]>([]);
  const [allPeople, setAllPeople] = useState<Person[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionInProgress, setActionInProgress] = useState(false);

  // Manual Add Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPhoneLabel, setNewPhoneLabel] = useState('mobile');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Contacts Picker Modal State
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [deviceContacts, setDeviceContacts] = useState<DeviceContactItem[]>([]);
  const [contactsSearch, setContactsSearch] = useState('');
  const [contactsLoading, setContactsLoading] = useState(false);

  const fetchPeople = useCallback(async () => {
    try {
      setLoading(true);
      const list = await getPeople(false);
      setPeople(list);
      const fullList = await getPeople(true);
      setAllPeople(fullList);
    } catch (err) {
      console.error('Failed to load people:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchPeople();
    }, [fetchPeople])
  );

  // Calculate outstanding balance for a given person using the unified signed ledger
  const getPersonBalance = useCallback(
    (personId: string) => {
      const personRef: CounterpartyRef = { type: 'person', personId };
      const netMinor = calculateNetBalance(financialState.ledgerEntries, personRef);
      const personEntries = financialState.ledgerEntries.filter(
        (e) => e.counterparty.type === 'person' && e.counterparty.personId === personId
      );
      const hasTransactions = personEntries.length > 0;
      const netRupees = rupees(netMinor);
      return { netMinor, netRupees, hasTransactions };
    },
    [financialState.ledgerEntries]
  );

  // Filter loan mappings that require explicit user review/confirmation
  const pendingReviews = useMemo(() => {
    const mappings = Object.values(financialState.loanMappings || {});
    return mappings.filter(
      (m) =>
        m.status === 'proposed_match' ||
        m.status === 'ambiguous' ||
        m.status === 'archived_match'
    );
  }, [financialState.loanMappings]);

  // Handle explicit confirmation of a loan mapping
  const handleConfirmMapping = async (
    loanId: string,
    personId: string,
    options?: { allowArchived?: boolean; reactivateFirst?: boolean }
  ) => {
    try {
      setActionInProgress(true);
      if (options?.reactivateFirst) {
        await unarchivePerson(personId);
      }
      const res = await confirmLoanMapping(loanId, personId, {
        allowArchived: options?.allowArchived,
      });
      if (!res.success) {
        Alert.alert('Link Failed', res.error || 'Failed to link loan to person');
      } else {
        await fetchPeople();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to link loan to person');
    } finally {
      setActionInProgress(false);
    }
  };

  // Filter people by search query
  const filteredPeople = useMemo(() => {
    if (!searchQuery.trim()) return people;
    const query = searchQuery.trim().toLowerCase();
    return people.filter((p) => {
      const matchName = p.name.toLowerCase().includes(query);
      const matchPhone = p.phoneNumbers.some(
        (pn) => pn.raw.includes(query) || pn.normalized.includes(query)
      );
      return matchName || matchPhone;
    });
  }, [people, searchQuery]);

  // Handle Manual Add Person
  const handleAddManual = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      Alert.alert('Required', 'Please enter a person name.');
      return;
    }

    try {
      setIsSubmitting(true);
      const phones = newPhone.trim()
        ? [{ raw: newPhone.trim(), label: newPhoneLabel }]
        : undefined;

      const result = await addPerson(trimmed, phones, 'manual');

      if (result.duplicate) {
        const existing = result.duplicate.existing;
        const phoneDesc = existing.phoneNumbers.map((p) => p.raw).join(', ');
        Alert.alert(
          'Person Already Exists',
          `A person with this phone number already exists:\n\n${existing.name}${phoneDesc ? ` (${phoneDesc})` : ''}\n\nWould you like to open their profile?`,
          [
            { text: 'Keep Editing', style: 'cancel' },
            {
              text: 'View Profile',
              onPress: () => {
                setShowAddModal(false);
                setNewName('');
                setNewPhone('');
                router.push(`/people/${existing.id}` as any);
              },
            },
          ]
        );
        return;
      }

      setShowAddModal(false);
      setNewName('');
      setNewPhone('');
      await fetchPeople();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to add person');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Open Device Contacts Picker
  const handleOpenContacts = async () => {
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permission Needed',
          'Expense Tracker needs contacts permission to import contacts for bill splitting.'
        );
        return;
      }

      setContactsLoading(true);
      setShowContactsModal(true);
      const { data } = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
        sort: Contacts.SortTypes.FirstName,
      });

      const withPhones: DeviceContactItem[] = ((data as any[]) || [])
        .filter((c: any) => c.name && c.phoneNumbers && c.phoneNumbers.length > 0)
        .map((c: any) => ({
          id: c.id,
          name: c.name,
          phoneNumbers: c.phoneNumbers,
        }));
      setDeviceContacts(withPhones);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to load device contacts');
    } finally {
      setContactsLoading(false);
    }
  };

  // Select Contact from Device
  const handleSelectContact = async (contact: DeviceContactItem) => {
    const name = contact.name || 'Unnamed Contact';
    const phones = deduplicatePhoneNumbers(
      (contact.phoneNumbers || []).map((pn) => ({
        raw: pn.number || '',
        label: pn.label || 'mobile',
      }))
    );

    try {
      const result = await addPerson(name, phones, 'contacts');

      if (result.duplicate) {
        const existing = result.duplicate.existing;
        Alert.alert(
          'Contact Already Added',
          `"${existing.name}" is already registered with this phone number.`,
          [
            { text: 'OK' },
            {
              text: 'View Profile',
              onPress: () => {
                setShowContactsModal(false);
                router.push(`/people/${existing.id}` as any);
              },
            },
          ]
        );
        return;
      }

      setShowContactsModal(false);
      await fetchPeople();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to add contact');
    }
  };

  // Filter device contacts
  const filteredContacts = useMemo(() => {
    if (!contactsSearch.trim()) return deviceContacts;
    const q = contactsSearch.trim().toLowerCase();
    return deviceContacts.filter((c) => {
      const matchName = (c.name || '').toLowerCase().includes(q);
      const matchPhone = (c.phoneNumbers || []).some((pn) => (pn.number || '').includes(q));
      return matchName || matchPhone;
    });
  }, [deviceContacts, contactsSearch]);

  const renderPendingReviews = () => {
    if (pendingReviews.length === 0) return null;
    return (
      <View style={styles.reviewsContainer}>
        <View style={styles.reviewsHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="git-pull-request-outline" size={18} color="#D97706" />
            <Text style={styles.reviewsTitle}>Pending Loan Reviews ({pendingReviews.length})</Text>
          </View>
          <Text style={styles.reviewsSubtitle}>Review and link legacy loans to people</Text>
        </View>
        {pendingReviews.map((mapping) => {
          const loan = loans.find((l) => l.id === mapping.loanId);
          const provMinor = mapping.counterpartyId
            ? calculateNetBalance(financialState.ledgerEntries, {
                type: 'legacy_counterparty',
                counterpartyId: mapping.counterpartyId,
              })
            : 0;
          const provRupees = rupees(provMinor);

          const isProposed = mapping.status === 'proposed_match';
          const isAmbiguous = mapping.status === 'ambiguous';
          const isArchived = mapping.status === 'archived_match';

          const candidatePerson = isProposed
            ? allPeople.find((p) => p.id === mapping.proposedPersonId)
            : isArchived
            ? allPeople.find(
                (p) => p.id === (mapping.proposedPersonId || mapping.candidatePersonIds?.[0])
              )
            : null;

          const candidateList = isAmbiguous
            ? (mapping.candidatePersonIds || [])
                .map((cid) => allPeople.find((p) => p.id === cid))
                .filter((p): p is Person => p !== undefined)
            : [];

          return (
            <View key={mapping.loanId} style={styles.reviewCard}>
              <View style={styles.reviewCardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.reviewLoanName}>{mapping.originalPersonName}</Text>
                  <Text style={styles.reviewLoanMeta}>
                    {loan ? (loan.type === 'lent' ? 'You lent' : 'You borrowed') : 'Loan'} •{' '}
                    {loan ? formatINR(loan.amount) : ''} •{' '}
                    {mapping.loanHistoricalStatus === 'settled' ? 'Settled' : 'Pending'}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    isProposed
                      ? styles.badgeProposed
                      : isAmbiguous
                      ? styles.badgeAmbiguous
                      : styles.badgeArchived,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      isProposed
                        ? { color: '#2563EB' }
                        : isAmbiguous
                        ? { color: '#D97706' }
                        : { color: '#7C3AED' },
                    ]}
                  >
                    {isProposed
                      ? 'Suggested Match'
                      : isAmbiguous
                      ? 'Multiple Matches'
                      : 'Archived Match'}
                  </Text>
                </View>
              </View>

              <View style={styles.provBalanceRow}>
                <Text style={styles.provBalanceLabel}>Provisional balance:</Text>
                <Text
                  style={[
                    styles.provBalanceValue,
                    { color: provMinor > 0 ? TEAL : provMinor < 0 ? RED : GREY },
                  ]}
                >
                  {provMinor > 0
                    ? `+${formatINR(provRupees)} (owes you)`
                    : provMinor < 0
                    ? `-${formatINR(Math.abs(provRupees))} (you owe)`
                    : '₹0 (settled)'}
                </Text>
              </View>

              {isProposed && candidatePerson && (
                <View style={styles.candidateActionRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.candidateLabel}>Suggested Person:</Text>
                    <Text style={styles.candidateName}>{candidatePerson.name}</Text>
                    {candidatePerson.phoneNumbers[0] && (
                      <Text style={styles.candidatePhone}>
                        {candidatePerson.phoneNumbers[0].raw}
                      </Text>
                    )}
                  </View>
                  <Pressable
                    style={styles.confirmBtn}
                    disabled={actionInProgress}
                    onPress={() => handleConfirmMapping(mapping.loanId, candidatePerson.id)}
                  >
                    <Text style={styles.confirmBtnText}>Confirm Match</Text>
                  </Pressable>
                </View>
              )}

              {isAmbiguous && (
                <View style={styles.ambiguousContainer}>
                  <Text style={styles.candidateLabel}>
                    Multiple contacts match. Choose who to link:
                  </Text>
                  {candidateList.map((cand) => (
                    <View key={cand.id} style={styles.ambiguousRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.candidateName}>{cand.name}</Text>
                        {cand.phoneNumbers[0] && (
                          <Text style={styles.candidatePhone}>
                            {cand.phoneNumbers[0].raw}
                          </Text>
                        )}
                      </View>
                      <Pressable
                        style={styles.confirmBtn}
                        disabled={actionInProgress}
                        onPress={() => handleConfirmMapping(mapping.loanId, cand.id)}
                      >
                        <Text style={styles.confirmBtnText}>Link to {cand.name.split(' ')[0]}</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              {isArchived && candidatePerson && (
                <View style={styles.archivedActionContainer}>
                  <Text style={styles.archivedWarningText}>
                    ⚠️ &quot;{candidatePerson.name}&quot; is currently archived.
                  </Text>
                  <Text style={styles.archivedSubtext}>
                    Linking will not automatically reactivate them unless you choose to.
                  </Text>
                  <View style={styles.archivedButtonsRow}>
                    <Pressable
                      style={[styles.confirmBtn, { backgroundColor: t.sub }]}
                      disabled={actionInProgress}
                      onPress={() =>
                        handleConfirmMapping(mapping.loanId, candidatePerson.id, {
                          allowArchived: true,
                        })
                      }
                    >
                      <Text style={styles.confirmBtnText}>Link (Keep Archived)</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.confirmBtn, { backgroundColor: TEAL }]}
                      disabled={actionInProgress}
                      onPress={() =>
                        handleConfirmMapping(mapping.loanId, candidatePerson.id, {
                          reactivateFirst: true,
                        })
                      }
                    >
                      <Text style={styles.confirmBtnText}>Reactivate &amp; Link</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Search & Actions Bar */}
      <View style={styles.headerBar}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={GREY} style={{ marginRight: 8 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search people or phone..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={18} color={GREY} />
            </Pressable>
          )}
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            style={[styles.actionBtn, { backgroundColor: 't.surface', borderColor: TEAL, borderWidth: 1 }]}
            onPress={handleOpenContacts}
          >
            <Ionicons name="call-outline" size={16} color={TEAL} style={{ marginRight: 6 }} />
            <Text style={[styles.actionBtnText, { color: TEAL }]}>From Contacts</Text>
          </Pressable>

          <Pressable
            style={[styles.actionBtn, { backgroundColor: TEAL }]}
            onPress={() => setShowAddModal(true)}
          >
            <Ionicons name="person-add" size={16} color="t.surface" style={{ marginRight: 6 }} />
            <Text style={[styles.actionBtnText, { color: 't.surface' }]}>Add Person</Text>
          </Pressable>
        </View>
      </View>

      {/* People Count Badge */}
      <View style={styles.countRow}>
        <Text style={styles.countText}>
          {filteredPeople.length} {filteredPeople.length === 1 ? 'person' : 'people'}
        </Text>
      </View>

      {/* People List */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={TEAL} />
        </View>
      ) : filteredPeople.length === 0 ? (
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
          {renderPendingReviews()}
          <View style={styles.centerContainer}>
            <Ionicons name="people-outline" size={64} color="#D1D5DB" />
            <Text style={styles.emptyTitle}>
              {searchQuery ? 'No matching people found' : 'No people added yet'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery
                ? 'Try searching with a different name or number.'
                : 'Add contacts or friends to split expenses and track balances.'}
            </Text>
            {!searchQuery && (
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
                <Pressable
                  style={[styles.actionBtn, { backgroundColor: TEAL, paddingHorizontal: 16 }]}
                  onPress={() => setShowAddModal(true)}
                >
                  <Text style={{ color: 't.surface', fontWeight: '700' }}>Add Manually</Text>
                </Pressable>
                <Pressable
                  style={[styles.actionBtn, { borderColor: TEAL, borderWidth: 1, paddingHorizontal: 16 }]}
                  onPress={handleOpenContacts}
                >
                  <Text style={{ color: TEAL, fontWeight: '700' }}>Pick Contacts</Text>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>
      ) : (
        <FlatList
          data={filteredPeople}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderPendingReviews}
          contentContainerStyle={{ paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          renderItem={({ item }) => {
            const { netMinor, netRupees, hasTransactions } = getPersonBalance(item.id);
            const primaryPhone = item.phoneNumbers[0]?.raw;

            return (
              <Pressable
                style={styles.personCard}
                onPress={() => router.push(`/people/${item.id}` as any)}
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {item.name.slice(0, 1).toUpperCase()}
                  </Text>
                </View>

                <View style={styles.personInfo}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.personName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.source === 'contacts' && (
                      <Ionicons name="book-outline" size={14} color={GREY} />
                    )}
                  </View>
                  {primaryPhone ? (
                    <Text style={styles.personPhone} numberOfLines={1}>
                      {primaryPhone}
                    </Text>
                  ) : (
                    <Text style={styles.personNoPhone}>No phone number</Text>
                  )}
                </View>

                <View style={styles.balanceContainer}>
                  {hasTransactions ? (
                    netMinor > 0 ? (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.balanceAmount, { color: TEAL }]}>
                          +{formatINR(netRupees)}
                        </Text>
                        <Text style={styles.balanceSubtext}>owes you</Text>
                      </View>
                    ) : netMinor < 0 ? (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.balanceAmount, { color: RED }]}>
                          -{formatINR(Math.abs(netRupees))}
                        </Text>
                        <Text style={styles.balanceSubtext}>you owe</Text>
                      </View>
                    ) : (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.balanceAmount, { color: GREY }]}>₹0</Text>
                        <Text style={styles.balanceSubtext}>settled</Text>
                      </View>
                    )
                  ) : (
                    <Text style={styles.balanceSubtext}>No dues</Text>
                  )}
                  <Ionicons name="chevron-forward" size={18} color="#D1D5DB" style={{ marginLeft: 6 }} />
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {/* Manual Add Person Modal */}
      <Modal
        visible={showAddModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowAddModal(false)}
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
                <Text style={styles.modalTitle}>Add Person</Text>
                <Pressable onPress={() => setShowAddModal(false)}>
                  <Ionicons name="close" size={24} color={GREY} />
                </Pressable>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Name *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Rahul Sharma"
                  value={newName}
                  onChangeText={setNewName}
                  autoFocus
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Phone Number (Optional)</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. 9876543210 or +91 9876543210"
                  value={newPhone}
                  onChangeText={setNewPhone}
                  keyboardType="phone-pad"
                />
                <Text style={styles.helperText}>
                  Indian numbers will be automatically formatted to canonical +91 format.
                </Text>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Phone Label</Text>
                <View style={styles.labelRow}>
                  {['mobile', 'work', 'home', 'other'].map((lbl) => (
                    <Pressable
                      key={lbl}
                      style={[
                        styles.labelChip,
                        newPhoneLabel === lbl && styles.labelChipActive,
                      ]}
                      onPress={() => setNewPhoneLabel(lbl)}
                    >
                      <Text
                        style={[
                          styles.labelChipText,
                          newPhoneLabel === lbl && styles.labelChipTextActive,
                        ]}
                      >
                        {lbl}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.modalButtons}>
                <Pressable
                  style={[styles.modalBtn, styles.cancelBtn]}
                  onPress={() => setShowAddModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.modalBtn, styles.saveBtn, isSubmitting && { opacity: 0.6 }]}
                  onPress={handleAddManual}
                  disabled={isSubmitting}
                >
                  <Text style={styles.saveBtnText}>
                    {isSubmitting ? 'Saving...' : 'Add Person'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Select from Contacts Modal */}
      <Modal
        visible={showContactsModal}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setShowContactsModal(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: 't.surface' }}>
          <View style={styles.contactsHeader}>
            <Pressable onPress={() => setShowContactsModal(false)} style={{ padding: 4 }}>
              <Ionicons name="arrow-back" size={24} color="#111827" />
            </Pressable>
            <Text style={styles.contactsTitle}>Select Contact</Text>
            <View style={{ width: 28 }} />
          </View>

          <View style={styles.contactsSearchBox}>
            <Ionicons name="search" size={18} color={GREY} style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search contacts by name or number..."
              value={contactsSearch}
              onChangeText={setContactsSearch}
            />
          </View>

          {contactsLoading ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={TEAL} />
              <Text style={{ marginTop: 12, color: GREY }}>Loading device contacts...</Text>
            </View>
          ) : filteredContacts.length === 0 ? (
            <View style={styles.centerContainer}>
              <Text style={styles.emptyTitle}>No contacts found</Text>
            </View>
          ) : (
            <FlatList
              data={filteredContacts}
              keyExtractor={(item) => item.id || String(Math.random())}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              renderItem={({ item }) => {
                const phone = item.phoneNumbers?.[0]?.number || '';
                return (
                  <Pressable
                    style={styles.contactItem}
                    onPress={() => handleSelectContact(item)}
                  >
                    <View style={styles.avatarSmall}>
                      <Text style={styles.avatarSmallText}>
                        {(item.name || 'U').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.contactName}>{item.name}</Text>
                      {phone ? (
                        <Text style={styles.contactPhone}>{phone}</Text>
                      ) : null}
                    </View>
                    <Ionicons name="add-circle-outline" size={22} color={TEAL} />
                  </Pressable>
                );
              }}
            />
          )}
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
  headerBar: {
    backgroundColor: 't.surface',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: t.rule,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: LIGHT_BG,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: t.ink,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  countRow: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  countText: {
    fontSize: 13,
    fontWeight: '600',
    color: GREY,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: 't.text',
    marginTop: 12,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    color: GREY,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 280,
  },
  personCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 't.surface',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.field,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0284C7',
  },
  personInfo: {
    flex: 1,
  },
  personName: {
    fontSize: 16,
    fontWeight: '600',
    color: t.ink,
  },
  personPhone: {
    fontSize: 13,
    color: GREY,
    marginTop: 2,
  },
  personNoPhone: {
    fontSize: 12,
    color: 't.dim',
    marginTop: 2,
    fontStyle: 'italic',
  },
  balanceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  balanceAmount: {
    fontSize: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  balanceSubtext: {
    fontSize: 11,
    color: GREY,
    marginTop: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: 't.surface',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 6,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: t.ink,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: 't.text',
    marginBottom: 6,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: t.ink,
  },
  helperText: {
    fontSize: 11,
    color: GREY,
    marginTop: 4,
  },
  labelRow: {
    flexDirection: 'row',
    gap: 8,
  },
  labelChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: LIGHT_BG,
  },
  labelChipActive: {
    backgroundColor: '#CCFBF1',
  },
  labelChipText: {
    fontSize: 12,
    color: GREY,
    textTransform: 'capitalize',
  },
  labelChipTextActive: {
    color: TEAL,
    fontWeight: '700',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelBtn: {
    backgroundColor: LIGHT_BG,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4B5563',
  },
  saveBtn: {
    backgroundColor: TEAL,
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: 't.surface',
  },
  contactsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.rule,
  },
  contactsTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: t.ink,
  },
  contactsSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: LIGHT_BG,
    borderRadius: 8,
    margin: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  contactItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.field,
  },
  avatarSmall: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarSmallText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#D97706',
  },
  contactName: {
    fontSize: 15,
    fontWeight: '600',
    color: t.ink,
  },
  contactPhone: {
    fontSize: 13,
    color: GREY,
    marginTop: 2,
  },
  reviewsContainer: {
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  reviewsHeader: {
    marginBottom: 10,
  },
  reviewsTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#92400E',
  },
  reviewsSubtitle: {
    fontSize: 12,
    color: '#B45309',
    marginTop: 2,
  },
  reviewCard: {
    backgroundColor: 't.surface',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: t.rule,
  },
  reviewCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  reviewLoanName: {
    fontSize: 15,
    fontWeight: '700',
    color: t.ink,
  },
  reviewLoanMeta: {
    fontSize: 12,
    color: GREY,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeProposed: {
    backgroundColor: '#EFF6FF',
  },
  badgeAmbiguous: {
    backgroundColor: '#FEF3C7',
  },
  badgeArchived: {
    backgroundColor: '#F5F3FF',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  provBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: t.field,
    marginBottom: 8,
  },
  provBalanceLabel: {
    fontSize: 12,
    color: GREY,
  },
  provBalanceValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  candidateActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: t.ground,
    borderRadius: 8,
    padding: 10,
  },
  candidateLabel: {
    fontSize: 11,
    color: GREY,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  candidateName: {
    fontSize: 14,
    fontWeight: '600',
    color: t.ink,
    marginTop: 1,
  },
  candidatePhone: {
    fontSize: 12,
    color: GREY,
  },
  confirmBtn: {
    backgroundColor: TEAL,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: 't.surface',
    fontSize: 13,
    fontWeight: '700',
  },
  ambiguousContainer: {
    backgroundColor: t.ground,
    borderRadius: 8,
    padding: 10,
  },
  ambiguousRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: t.rule,
    marginTop: 6,
  },
  archivedActionContainer: {
    backgroundColor: '#FDF2F8',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FCE7F3',
  },
  archivedWarningText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#9D174D',
  },
  archivedSubtext: {
    fontSize: 12,
    color: '#BE185D',
    marginTop: 2,
    marginBottom: 8,
  },
  archivedButtonsRow: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
  },
  });
}
