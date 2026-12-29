import { Ionicons } from '@expo/vector-icons';
import type { MembershipRole } from '@elise/contracts';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as Linking from 'expo-linking';
import { mobileApi, type TrustedPerson } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { useTabBarPadding } from './tabBarSpace';
import { colors } from '../theme';
import { Text, TextInput } from '../ui/Text';

type PersonDraft = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  relation: string;
  isEmergency: boolean;
  hasAccess: boolean;
  role: 'ADMINISTRATOR' | 'CAREGIVER' | 'VIEWER';
  username: string;
  temporaryPassword: string;
};

const blankDraft = (): PersonDraft => ({
  firstName: '',
  lastName: '',
  phone: '',
  email: '',
  relation: '',
  isEmergency: false,
  hasAccess: false,
  role: 'CAREGIVER',
  username: '',
  temporaryPassword: '',
});

const roleLabel = (role: MembershipRole | null) =>
  role === 'OWNER'
    ? t('mobilePeoplePanel.owner')
    : role === 'ADMINISTRATOR'
      ? t('mobilePeoplePanel.administrator')
      : role === 'CAREGIVER'
        ? t('mobilePeoplePanel.caregiver')
        : role === 'VIEWER'
          ? t('mobilePeoplePanel.readOnly')
          : t('mobilePeoplePanel.contact');

export function MobilePeoplePanel({
  server,
  token,
  role,
  onBackToSettings,
}: {
  server: SavedServer;
  token: string;
  role: MembershipRole;
  onBackToSettings: () => void;
}) {
  const tabBarPadding = useTabBarPadding(28);
  const canManage = role === 'OWNER' || role === 'ADMINISTRATOR';
  const [people, setPeople] = useState<TrustedPerson[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'ACCESS' | 'EMERGENCY' | 'DISABLED'>('ALL');
  const [editor, setEditor] = useState<TrustedPerson | 'new' | null>(null);
  const [draft, setDraft] = useState<PersonDraft>(blankDraft());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<TrustedPerson | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState('');

  const load = async () => {
    try {
      setPeople(await mobileApi.people(server, token));
      setNotice('');
    } catch {
      setNotice(t('mobilePeoplePanel.peopleAreNotAvailableRight'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [server.id, token]);

  const edit = (person?: TrustedPerson) => {
    setError('');
    setEditor(person ?? 'new');
    setDraft(
      person
        ? {
            firstName: person.firstName,
            lastName: person.lastName,
            phone: person.phone ?? '',
            email: person.email ?? '',
            relation: person.relation ?? '',
            isEmergency: person.isEmergency,
            hasAccess: person.hasAccount,
            role: person.role && person.role !== 'OWNER' ? person.role : 'CAREGIVER',
            username: person.username ?? '',
            temporaryPassword: '',
          }
        : blankDraft(),
    );
  };

  const save = async () => {
    if (!editor || saving) return;
    const existing = editor === 'new' ? null : editor;
    if (
      !draft.firstName.trim() ||
      !draft.lastName.trim() ||
      (!draft.phone.trim() && !draft.email.trim())
    ) {
      setError(t('mobilePeoplePanel.enterTheNameAndA'));
      return;
    }
    const needsNewAccess = draft.hasAccess && (!existing || !existing.hasAccount);
    if (needsNewAccess && (!draft.username.trim() || draft.temporaryPassword.length < 12)) {
      setError(t('mobilePeoplePanel.aUsernameAndA12'));
      return;
    }

    setSaving(true);
    setError('');
    try {
      if (!existing) {
        await mobileApi.createPerson(server, token, {
          firstName: draft.firstName.trim(),
          lastName: draft.lastName.trim(),
          phone: draft.phone.trim(),
          email: draft.email.trim(),
          relation: draft.relation.trim(),
          isEmergency: draft.isEmergency,
          ...(draft.hasAccess
            ? {
                access: {
                  role: draft.role,
                  username: draft.username.trim(),
                  temporaryPassword: draft.temporaryPassword,
                },
              }
            : {}),
        });
      } else {
        await mobileApi.updatePerson(server, token, existing.id, {
          firstName: draft.firstName.trim(),
          lastName: draft.lastName.trim(),
          phone: draft.phone.trim(),
          email: draft.email.trim(),
          relation: draft.relation.trim(),
          isEmergency: draft.isEmergency,
        });
        if (!existing.hasAccount && draft.hasAccess) {
          await mobileApi.updatePersonAccess(server, token, existing.id, {
            action: 'create',
            role: draft.role,
            username: draft.username.trim(),
            temporaryPassword: draft.temporaryPassword,
          });
        } else if (existing.hasAccount && existing.role !== draft.role) {
          await mobileApi.updatePersonAccess(server, token, existing.id, {
            action: 'role',
            role: draft.role,
          });
        }
      }
      setEditor(null);
      setDraft(blankDraft());
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t('mobilePeoplePanel.thisProfileCouldNotBe'),
      );
    } finally {
      setSaving(false);
    }
  };

  const access = (person: TrustedPerson, action: 'disable' | 'enable' | 'restore') => {
    const question =
      action === 'restore'
        ? t('mobilePeoplePanel.restoreThisProfileTheirAccess')
        : t('mobilePeoplePanel.confirmThisAccessChange');
    Alert.alert(question, undefined, [
      { text: t('mobilePeoplePanel.cancel'), style: 'cancel' },
      {
        text: t('mobilePeoplePanel.confirm'),
        onPress: () => {
          void mobileApi
            .updatePersonAccess(server, token, person.id, { action })
            .then(load)
            .catch(() => setNotice(t('mobilePeoplePanel.theAccessChangeDidNot')));
        },
      },
    ]);
  };

  const resetPassword = async () => {
    if (!passwordTarget || temporaryPassword.length < 12) return;
    try {
      await mobileApi.updatePersonAccess(server, token, passwordTarget.id, {
        action: 'reset-password',
        temporaryPassword,
      });
      setPasswordTarget(null);
      setTemporaryPassword('');
      setNotice(t('mobilePeoplePanel.theTemporaryPasswordWasSaved'));
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : t('mobilePeoplePanel.theResetFailed'));
    }
  };

  const archive = (person: TrustedPerson) =>
    Alert.alert(
      t('mobilePeoplePanel.archiveThisProfile'),
      t('mobilePeoplePanel.theirHistoryWillBeKept'),
      [
        { text: t('mobilePeoplePanel.cancel'), style: 'cancel' },
        {
          text: t('mobilePeoplePanel.archive'),
          style: 'destructive',
          onPress: () => {
            void mobileApi
              .archivePerson(server, token, person.id)
              .then(load)
              .catch(() => setNotice(t('mobilePeoplePanel.theProfileCouldNotBe')));
          },
        },
      ],
    );

  const visible = useMemo(
    () =>
      people.filter((person) => {
        const haystack =
          `${person.firstName} ${person.lastName} ${person.relation ?? ''} ${person.email ?? ''}`.toLocaleLowerCase();
        if (!haystack.includes(query.trim().toLocaleLowerCase())) return false;
        if (filter === 'ACCESS')
          return person.hasAccount && !person.accessDisabled && !person.archived;
        if (filter === 'EMERGENCY') return person.isEmergency && !person.archived;
        if (filter === 'DISABLED') return person.accessDisabled || person.archived;
        return !person.archived;
      }),
    [filter, people, query],
  );
  const activePeople = people.filter(({ archived }) => !archived).length;
  const activeAccess = people.filter(
    ({ hasAccount, accessDisabled, archived }) => hasAccount && !accessDisabled && !archived,
  ).length;
  const emergencyContacts = people.filter(
    ({ isEmergency, archived }) => isEmergency && !archived,
  ).length;

  return (
    <>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.scroll, tabBarPadding]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('mobilePeoplePanel.backToSettings')}
          style={s.backButton}
          onPress={onBackToSettings}
        >
          <Ionicons name="arrow-back-outline" size={17} color={colors.blue} />
          <Text style={s.backButtonText}>{t('mobilePeoplePanel.backToSettings')}</Text>
        </Pressable>
        <View style={s.hero}>
          <View style={s.heroHeadingRow}>
            <View style={s.heroHeadingCopy}>
              <Text style={s.heroEyebrow}>{t('mobilePeoplePanel.circleOfTrust')}</Text>
              <Text style={s.heroTitle}>{t('mobilePeoplePanel.people')}</Text>
            </View>
          </View>
          <Text style={s.heroSubtitle}>{t('mobilePeoplePanel.theRightPeopleWithThe')}</Text>
          {canManage ? (
            <View style={s.heroFooter}>
              <Pressable accessibilityRole="button" style={s.addButton} onPress={() => edit()}>
                <Ionicons name="add" size={19} color={colors.onDark} />
                <Text style={s.addText}>{t('mobilePeoplePanel.addAPerson')}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        <View style={s.summary}>
          <Summary
            icon="people-outline"
            value={activePeople}
            label={t('mobilePeoplePanel.peopleSaved')}
          />
          <View style={s.summaryDivider} />
          <Summary
            icon="shield-checkmark-outline"
            value={activeAccess}
            label={t('mobilePeoplePanel.withEliseAccess')}
          />
          <View style={s.summaryDivider} />
          <Summary
            icon="notifications-outline"
            value={emergencyContacts}
            label={t('mobilePeoplePanel.priorityContacts')}
          />
        </View>

        <View style={s.search}>
          <Ionicons name="search-outline" size={18} color={colors.ink3} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('mobilePeoplePanel.searchByNameRelationshipOr')}
            placeholderTextColor={colors.ink4}
            accessibilityLabel={t('mobilePeoplePanel.searchPeople')}
            style={s.searchInput}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.filters}
        >
          {(
            [
              ['ALL', t('mobilePeoplePanel.all')],
              ['ACCESS', t('mobilePeoplePanel.withAccess')],
              ['EMERGENCY', t('mobilePeoplePanel.emergency')],
              ['DISABLED', t('mobilePeoplePanel.disabled')],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === key }}
              onPress={() => setFilter(key)}
              style={[s.filter, filter === key && s.filterActive]}
            >
              <Text style={[s.filterText, filter === key && s.filterTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {notice ? (
          <Text accessibilityRole="alert" style={s.notice}>
            {notice}
          </Text>
        ) : null}
        {loading ? <Text style={s.muted}>{t('mobilePeoplePanel.loadingPeople')}</Text> : null}
        {!loading && !visible.length ? (
          <View style={s.empty}>
            <Ionicons name="people-outline" size={28} color={colors.blue} />
            <Text style={s.cardTitle}>{t('mobilePeoplePanel.nobodyMatchesThisView')}</Text>
            <Text style={s.muted}>{t('mobilePeoplePanel.changeTheSearchOrChoose')}</Text>
          </View>
        ) : null}

        {visible.map((person) => (
          <View
            key={person.id}
            style={[s.personCard, (person.accessDisabled || person.archived) && s.personCardMuted]}
          >
            <View style={s.personHead}>
              <View style={s.avatar}>
                <Text style={s.avatarText}>
                  {`${person.firstName[0] ?? ''}${person.lastName[0] ?? ''}`.toUpperCase()}
                </Text>
              </View>
              <View style={s.personIdentity}>
                <Text style={s.cardTitle}>
                  {person.firstName} {person.lastName}
                </Text>
                <Text style={s.muted}>
                  {person.relation || t('mobilePeoplePanel.relationshipNotSpecified')}
                </Text>
              </View>
              {person.isEmergency ? (
                <View style={s.priority}>
                  <Ionicons name="notifications" size={13} color={colors.alert} />
                  <Text style={s.priorityText}>{person.priority + 1}</Text>
                </View>
              ) : null}
            </View>
            <View style={s.badges}>
              <View style={s.roleBadge}>
                <Ionicons
                  name={person.hasAccount ? 'shield-checkmark-outline' : 'person-outline'}
                  size={13}
                  color={colors.blue}
                />
                <Text style={s.roleText}>{roleLabel(person.role)}</Text>
              </View>
              {person.isEmergency ? (
                <Text style={s.emergencyBadge}>{t('mobilePeoplePanel.priorityContact')}</Text>
              ) : null}
              {person.accessDisabled ? (
                <Text style={s.disabledBadge}>{t('mobilePeoplePanel.accessDisabled')}</Text>
              ) : null}
              {person.archived ? (
                <Text style={s.disabledBadge}>{t('mobilePeoplePanel.archived')}</Text>
              ) : null}
            </View>
            {person.phone ? (
              <Pressable
                style={s.contactLine}
                onPress={() => void Linking.openURL(`tel:${person.phone}`)}
              >
                <Ionicons name="call-outline" size={15} color={colors.blue} />
                <Text style={s.contactText}>{person.phone}</Text>
              </Pressable>
            ) : null}
            {person.email ? (
              <Pressable
                style={s.contactLine}
                onPress={() => void Linking.openURL(`mailto:${person.email}`)}
              >
                <Ionicons name="mail-outline" size={15} color={colors.blue} />
                <Text style={s.contactText}>{person.email}</Text>
              </Pressable>
            ) : null}
            {person.username ? (
              <Text style={s.username}>
                <Ionicons name="person-circle-outline" size={14} color={colors.ink3} /> @
                {person.username}
              </Text>
            ) : null}
            <View style={s.footer}>
              <Text style={[s.accessState, person.accessDisabled && s.accessOff]}>
                {person.hasAccount
                  ? person.accessDisabled
                    ? t('mobilePeoplePanel.accessSuspended')
                    : t('mobilePeoplePanel.accessActive')
                  : t('mobilePeoplePanel.contactOnly')}
              </Text>
              {person.isCurrentUser ? (
                <Text style={s.muted}>{t('mobilePeoplePanel.yourAccount')}</Text>
              ) : null}
            </View>
            {canManage && !person.isCurrentUser ? (
              <View style={s.actions}>
                <Pressable style={s.outlineButton} onPress={() => edit(person)}>
                  <Text style={s.outlineText}>{t('mobilePeoplePanel.viewProfile')}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.blue} />
                </Pressable>
                {person.archived ? (
                  <Pressable style={s.actionButton} onPress={() => void access(person, 'restore')}>
                    <Text style={s.actionText}>{t('mobilePeoplePanel.restore')}</Text>
                  </Pressable>
                ) : person.hasAccount ? (
                  <Pressable
                    style={s.actionButton}
                    onPress={() =>
                      void access(person, person.accessDisabled ? 'enable' : 'disable')
                    }
                  >
                    <Text style={s.actionText}>
                      {person.accessDisabled
                        ? t('mobilePeoplePanel.reactivate')
                        : t('mobilePeoplePanel.suspend')}
                    </Text>
                  </Pressable>
                ) : null}
                {person.hasAccount && !person.accessDisabled && !person.archived ? (
                  <Pressable
                    style={s.actionButton}
                    onPress={() => {
                      setPasswordTarget(person);
                      setTemporaryPassword('');
                    }}
                  >
                    <Text style={s.actionText}>{t('mobilePeoplePanel.resetThePassword')}</Text>
                  </Pressable>
                ) : null}
                {!person.archived ? (
                  <Pressable style={s.archiveButton} onPress={() => archive(person)}>
                    <Text style={s.archiveText}>{t('mobilePeoplePanel.archiveTheProfile')}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        ))}
      </ScrollView>

      <Modal
        visible={Boolean(editor)}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setEditor(null)}
      >
        <View style={s.modalShell}>
          <View style={s.modalHeader}>
            <View>
              <Text style={s.eyebrow}>
                {editor === 'new'
                  ? t('mobilePeoplePanel.newPerson')
                  : t('mobilePeoplePanel.editProfile')}
              </Text>
              <Text style={s.modalTitle}>
                {editor === 'new'
                  ? t('mobilePeoplePanel.addToTheCircle')
                  : editor
                    ? `${editor.firstName} ${editor.lastName}`
                    : ''}
              </Text>
            </View>
            <Pressable
              accessibilityLabel={t('mobilePeoplePanel.close')}
              style={s.closeButton}
              onPress={() => setEditor(null)}
            >
              <Ionicons name="close" size={22} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={s.form} keyboardShouldPersistTaps="handled">
            <Field
              label={t('mobilePeoplePanel.firstName')}
              value={draft.firstName}
              onChange={(value) => setDraft({ ...draft, firstName: value })}
            />
            <Field
              label={t('mobilePeoplePanel.lastName')}
              value={draft.lastName}
              onChange={(value) => setDraft({ ...draft, lastName: value })}
            />
            <Field
              label={t('mobilePeoplePanel.phone')}
              keyboardType="phone-pad"
              value={draft.phone}
              onChange={(value) => setDraft({ ...draft, phone: value })}
            />
            <Field
              label="Email"
              keyboardType="email-address"
              value={draft.email}
              onChange={(value) => setDraft({ ...draft, email: value })}
            />
            <Field
              label={t('mobilePeoplePanel.relationshipToTheResident')}
              value={draft.relation}
              onChange={(value) => setDraft({ ...draft, relation: value })}
            />
            <Toggle
              label={t('mobilePeoplePanel.emergencyContact')}
              detail={t('mobilePeoplePanel.shownInThePriorityCall')}
              value={draft.isEmergency}
              onChange={(value) => setDraft({ ...draft, isEmergency: value })}
            />
            {editor === 'new' || (editor && !editor.hasAccount) ? (
              <Toggle
                label={t('mobilePeoplePanel.giveAccessToElise')}
                detail={t('mobilePeoplePanel.thePasswordMustBeChanged')}
                value={draft.hasAccess}
                onChange={(value) => setDraft({ ...draft, hasAccess: value })}
              />
            ) : null}
            {(draft.hasAccess || (editor !== 'new' && editor?.hasAccount)) &&
            editor !== null &&
            (editor === 'new' || editor.role !== 'OWNER') ? (
              <>
                <Text style={s.fieldLabel}>{t('mobilePeoplePanel.roleInElise')}</Text>
                <View style={s.roleChoices}>
                  {[
                    ...(role === 'OWNER'
                      ? [['ADMINISTRATOR', t('mobilePeoplePanel.administrator')] as const]
                      : []),
                    ['CAREGIVER', t('mobilePeoplePanel.caregiver')] as const,
                    ['VIEWER', t('mobilePeoplePanel.readOnly')] as const,
                  ].map(([value, label]) => (
                    <Pressable
                      key={value}
                      onPress={() => setDraft({ ...draft, role: value })}
                      style={[s.filter, draft.role === value && s.filterActive]}
                    >
                      <Text style={[s.filterText, draft.role === value && s.filterTextActive]}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {editor === 'new' || !editor.hasAccount ? (
                  <>
                    <Field
                      label={t('mobilePeoplePanel.username')}
                      autoCapitalize="none"
                      value={draft.username}
                      onChange={(value) => setDraft({ ...draft, username: value })}
                    />
                    <Field
                      label={t('mobilePeoplePanel.temporaryPassword12CharactersMinimum')}
                      secure
                      value={draft.temporaryPassword}
                      onChange={(value) => setDraft({ ...draft, temporaryPassword: value })}
                    />
                  </>
                ) : null}
              </>
            ) : null}
            {error ? (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            ) : null}
            <View style={s.formActions}>
              <Pressable style={s.outlineButton} onPress={() => setEditor(null)}>
                <Text style={s.outlineText}>{t('mobilePeoplePanel.cancel')}</Text>
              </Pressable>
              <Pressable
                disabled={saving}
                style={[s.saveButton, saving && s.disabled]}
                onPress={() => void save()}
              >
                <Text style={s.saveText}>
                  {saving ? t('mobilePeoplePanel.saving') : t('mobilePeoplePanel.save')}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </Modal>

      <Modal
        visible={Boolean(passwordTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setPasswordTarget(null)}
      >
        <View style={s.passwordBackdrop}>
          <View style={s.passwordDialog}>
            <Text style={s.modalTitle}>{t('mobilePeoplePanel.newTemporaryPassword')}</Text>
            <Text style={s.muted}>{t('mobilePeoplePanel.n12CharactersMinimumTheyWill')}</Text>
            <TextInput
              style={s.input}
              value={temporaryPassword}
              onChangeText={setTemporaryPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder={t('mobilePeoplePanel.temporaryPassword')}
            />
            <View style={s.formActions}>
              <Pressable style={s.outlineButton} onPress={() => setPasswordTarget(null)}>
                <Text style={s.outlineText}>{t('mobilePeoplePanel.cancel')}</Text>
              </Pressable>
              <Pressable
                disabled={temporaryPassword.length < 12}
                style={[s.saveButton, temporaryPassword.length < 12 && s.disabled]}
                onPress={() => void resetPassword()}
              >
                <Text style={s.saveText}>{t('mobilePeoplePanel.save')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function Summary({
  icon,
  value,
  label,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  value: number;
  label: string;
}) {
  return (
    <View style={s.summaryItem}>
      <Ionicons name={icon} size={18} color={colors.blue} />
      <Text style={s.summaryValue}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  keyboardType = 'default',
  secure = false,
  autoCapitalize,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  keyboardType?: 'default' | 'phone-pad' | 'email-address';
  secure?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}) {
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={s.input}
        value={value}
        onChangeText={onChange}
        keyboardType={keyboardType}
        secureTextEntry={secure}
        autoCapitalize={autoCapitalize ?? 'sentences'}
      />
    </View>
  );
}

function Toggle({
  label,
  detail,
  value,
  onChange,
}: {
  label: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={s.toggleRow}
      onPress={() => onChange(!value)}
    >
      <View style={s.toggleCopy}>
        <Text style={s.cardTitle}>{label}</Text>
        <Text style={s.muted}>{detail}</Text>
      </View>
      <View style={[s.toggle, value && s.toggleOn]}>
        <View style={[s.toggleKnob, value && s.toggleKnobOn]} />
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 28,
    gap: 12,
    backgroundColor: colors.ground,
  },
  backButton: {
    alignSelf: 'flex-start',
    minHeight: 36,
    paddingHorizontal: 8,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backButtonText: { color: colors.blue, fontSize: 14, fontWeight: '600' },
  hero: { gap: 5 },
  heroHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroHeadingCopy: { minWidth: 0, flex: 1 },
  heroEyebrow: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  heroTitle: {
    marginTop: 4,
    color: colors.ink,
    fontSize: 28,
    flexShrink: 1,
  },
  heroSubtitle: { fontSize: 16, lineHeight: 23, color: colors.ink3, flexShrink: 1 },
  heroFooter: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'flex-start',
    gap: 8,
  },
  eyebrow: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  addButton: {
    alignSelf: 'flex-start',
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.navy,
  },
  addText: { color: colors.onDark, fontSize: 16, fontWeight: '600', flexShrink: 1 },
  summary: {
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
  },
  summaryItem: { flex: 1, alignItems: 'center', gap: 3 },
  summaryValue: { color: colors.ink, fontSize: 20, fontWeight: '600' },
  summaryLabel: { color: colors.ink3, fontSize: 13, textAlign: 'center' },
  summaryDivider: { height: 37, width: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  search: {
    minHeight: 46,
    paddingHorizontal: 13,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, color: colors.ink, fontSize: 14, paddingVertical: 8 },
  filters: { gap: 7, paddingBottom: 2 },
  filter: {
    minHeight: 35,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  filterActive: { borderColor: colors.navy, backgroundColor: colors.navy },
  filterText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  filterTextActive: { color: colors.onDark },
  notice: {
    padding: 11,
    borderRadius: 11,
    color: colors.alert,
    backgroundColor: colors.alertSoft,
    fontSize: 13,
  },
  muted: { color: colors.ink3, fontSize: 13, lineHeight: 20 },
  empty: {
    minHeight: 140,
    padding: 18,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: colors.surface,
  },
  personCard: {
    padding: 15,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 10,
    backgroundColor: colors.surface,
  },
  personCardMuted: { opacity: 0.7 },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  avatarText: { color: colors.onDark, fontSize: 14, fontWeight: '600' },
  personIdentity: { flex: 1, gap: 3 },
  cardTitle: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  priority: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  priorityText: { color: colors.alert, fontSize: 13, fontWeight: '600' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.fill2,
  },
  roleText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  emergencyBadge: {
    color: colors.alert,
    backgroundColor: colors.warnSoft,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
    fontSize: 13,
    fontWeight: '600',
  },
  disabledBadge: {
    color: colors.ink3,
    backgroundColor: colors.fill,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
    fontSize: 13,
    fontWeight: '600',
  },
  contactLine: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 24 },
  contactText: { color: colors.blue, fontSize: 13 },
  username: { color: colors.ink3, fontSize: 13 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 9,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  accessState: { color: colors.ok, fontSize: 13, fontWeight: '600' },
  accessOff: { color: colors.alert },
  actions: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 9,
    gap: 7,
  },
  outlineButton: {
    minHeight: 40,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
  },
  outlineText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  actionButton: { paddingVertical: 8, alignItems: 'flex-start' },
  actionText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  archiveButton: { paddingVertical: 8, alignItems: 'flex-start' },
  archiveText: { color: colors.alert, fontSize: 13, fontWeight: '600' },
  modalShell: { flex: 1, backgroundColor: colors.ground },
  modalHeader: {
    minHeight: 77,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { marginTop: 4, color: colors.ink, fontSize: 25 },
  closeButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  form: { padding: 18, paddingBottom: 36, gap: 12 },
  field: { gap: 6 },
  fieldLabel: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  input: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.ink,
    backgroundColor: colors.surface,
    fontSize: 14,
  },
  toggleRow: {
    minHeight: 63,
    padding: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
  },
  toggleCopy: { flex: 1, gap: 4 },
  toggle: {
    width: 40,
    height: 24,
    padding: 3,
    borderRadius: 12,
    justifyContent: 'center',
    backgroundColor: colors.fill2,
  },
  toggleOn: { backgroundColor: colors.okMid },
  toggleKnob: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.surface },
  toggleKnobOn: { alignSelf: 'flex-end' },
  roleChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  error: { color: colors.alert, fontSize: 13 },
  formActions: { marginTop: 8, flexDirection: 'row', gap: 9 },
  saveButton: {
    minHeight: 42,
    flex: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  saveText: { color: colors.onDark, fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  passwordBackdrop: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    backgroundColor: 'rgba(11, 41, 72, 0.35)',
  },
  passwordDialog: { padding: 18, borderRadius: 18, gap: 12, backgroundColor: colors.surface },
});
