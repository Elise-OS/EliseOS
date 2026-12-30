import type { MembershipRole } from '@elise/contracts';
import * as Linking from 'expo-linking';
import {
  BellRing,
  CircleUserRound,
  Mail,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { mobileApi, type TrustedPerson } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors, radius } from '../theme';
import { Field } from '../ui/Field';
import {
  BottomSheet,
  Card,
  Chips,
  EmptyText,
  PageTitle,
  Row,
  StateText,
  TextAction,
  Toggle,
} from '../ui/panel';
import { Text, TextInput } from '../ui/Text';
import { useTabBarPadding } from './tabBarSpace';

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
        <PageTitle
          over={t('mobilePeoplePanel.circleOfTrust')}
          title={t('mobilePeoplePanel.people')}
          detail={t('mobilePeoplePanel.theRightPeopleWithThe')}
          onBack={onBackToSettings}
          backLabel={t('mobilePeoplePanel.backToSettings')}
        />
        {canManage ? (
          <PrimaryButton
            label={t('mobilePeoplePanel.addAPerson')}
            icon={<Plus size={20} color={colors.onDark} />}
            onPress={() => edit()}
          />
        ) : null}

        <Card style={s.summary}>
          <Summary
            icon={UsersRound}
            value={activePeople}
            label={t('mobilePeoplePanel.peopleSaved')}
          />
          <Summary
            icon={ShieldCheck}
            value={activeAccess}
            label={t('mobilePeoplePanel.withEliseAccess')}
          />
          <Summary
            icon={BellRing}
            value={emergencyContacts}
            label={t('mobilePeoplePanel.priorityContacts')}
          />
        </Card>

        <View style={s.search}>
          <Search size={20} strokeWidth={1.8} color={colors.ink3} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('mobilePeoplePanel.searchByNameRelationshipOr')}
            placeholderTextColor={colors.ink4}
            selectionColor={colors.blue}
            accessibilityLabel={t('mobilePeoplePanel.searchPeople')}
            style={s.searchInput}
          />
        </View>

        <Chips
          scroll
          label={t('mobilePeoplePanel.searchPeople')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'ALL', label: t('mobilePeoplePanel.all') },
            { value: 'ACCESS', label: t('mobilePeoplePanel.withAccess') },
            { value: 'EMERGENCY', label: t('mobilePeoplePanel.emergency') },
            { value: 'DISABLED', label: t('mobilePeoplePanel.disabled') },
          ]}
        />

        {notice ? (
          <Text accessibilityRole="alert" style={s.notice}>
            {notice}
          </Text>
        ) : null}
        {loading ? <Text style={s.muted}>{t('mobilePeoplePanel.loadingPeople')}</Text> : null}
        {!loading && !visible.length ? (
          <Card>
            <EmptyText
              title={t('mobilePeoplePanel.nobodyMatchesThisView')}
              detail={t('mobilePeoplePanel.changeTheSearchOrChoose')}
            />
          </Card>
        ) : null}

        {visible.map((person) => (
          <PersonCard
            key={person.id}
            person={person}
            canManage={canManage}
            onEdit={() => edit(person)}
            onAccess={(action) => access(person, action)}
            onResetPassword={() => {
              setPasswordTarget(person);
              setTemporaryPassword('');
            }}
            onArchive={() => archive(person)}
          />
        ))}
      </ScrollView>

      <BottomSheet
        visible={Boolean(editor)}
        title={
          editor === 'new'
            ? t('mobilePeoplePanel.addToTheCircle')
            : editor
              ? `${editor.firstName} ${editor.lastName}`
              : ''
        }
        detail={
          editor === 'new' ? t('mobilePeoplePanel.newPerson') : t('mobilePeoplePanel.editProfile')
        }
        closeLabel={t('mobilePeoplePanel.close')}
        locked={saving}
        onClose={() => setEditor(null)}
        footer={
          <>
            {error ? (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            ) : null}
            <PrimaryButton
              label={saving ? t('mobilePeoplePanel.saving') : t('mobilePeoplePanel.save')}
              busy={saving}
              onPress={() => void save()}
            />
            <SecondaryButton
              label={t('mobilePeoplePanel.cancel')}
              disabled={saving}
              onPress={() => setEditor(null)}
            />
          </>
        }
      >
        <Field
          label={t('mobilePeoplePanel.firstName')}
          value={draft.firstName}
          onChangeText={(value) => setDraft({ ...draft, firstName: value })}
        />
        <Field
          label={t('mobilePeoplePanel.lastName')}
          value={draft.lastName}
          onChangeText={(value) => setDraft({ ...draft, lastName: value })}
        />
        <Field
          label={t('mobilePeoplePanel.phone')}
          keyboardType="phone-pad"
          value={draft.phone}
          onChangeText={(value) => setDraft({ ...draft, phone: value })}
        />
        <Field
          label="Email"
          keyboardType="email-address"
          autoCapitalize="none"
          value={draft.email}
          onChangeText={(value) => setDraft({ ...draft, email: value })}
        />
        <Field
          label={t('mobilePeoplePanel.relationshipToTheResident')}
          value={draft.relation}
          onChangeText={(value) => setDraft({ ...draft, relation: value })}
        />
        <View>
          <Row
            title={t('mobilePeoplePanel.emergencyContact')}
            detail={t('mobilePeoplePanel.shownInThePriorityCall')}
            trailing={
              <Toggle
                label={t('mobilePeoplePanel.emergencyContact')}
                value={draft.isEmergency}
                onChange={(value) => setDraft({ ...draft, isEmergency: value })}
              />
            }
          />
          {editor === 'new' || (editor && !editor.hasAccount) ? (
            <Row
              title={t('mobilePeoplePanel.giveAccessToElise')}
              detail={t('mobilePeoplePanel.thePasswordMustBeChanged')}
              trailing={
                <Toggle
                  label={t('mobilePeoplePanel.giveAccessToElise')}
                  value={draft.hasAccess}
                  onChange={(value) => setDraft({ ...draft, hasAccess: value })}
                />
              }
            />
          ) : null}
        </View>
        {(draft.hasAccess || (editor !== 'new' && editor?.hasAccount)) &&
        editor !== null &&
        (editor === 'new' || editor.role !== 'OWNER') ? (
          <>
            <View style={s.field}>
              <Text style={s.fieldLabel}>{t('mobilePeoplePanel.roleInElise')}</Text>
              <Chips<PersonDraft['role']>
                label={t('mobilePeoplePanel.roleInElise')}
                value={draft.role}
                onChange={(value) => setDraft({ ...draft, role: value })}
                options={[
                  ...(role === 'OWNER'
                    ? [
                        {
                          value: 'ADMINISTRATOR' as const,
                          label: t('mobilePeoplePanel.administrator'),
                        },
                      ]
                    : []),
                  { value: 'CAREGIVER', label: t('mobilePeoplePanel.caregiver') },
                  { value: 'VIEWER', label: t('mobilePeoplePanel.readOnly') },
                ]}
              />
            </View>
            {editor === 'new' || !editor.hasAccount ? (
              <>
                <Field
                  label={t('mobilePeoplePanel.username')}
                  autoCapitalize="none"
                  value={draft.username}
                  onChangeText={(value) => setDraft({ ...draft, username: value })}
                />
                <Field
                  label={t('mobilePeoplePanel.temporaryPassword12CharactersMinimum')}
                  secureTextEntry
                  autoCapitalize="none"
                  value={draft.temporaryPassword}
                  onChangeText={(value) => setDraft({ ...draft, temporaryPassword: value })}
                />
              </>
            ) : null}
          </>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={Boolean(passwordTarget)}
        title={t('mobilePeoplePanel.newTemporaryPassword')}
        detail={t('mobilePeoplePanel.n12CharactersMinimumTheyWill')}
        closeLabel={t('mobilePeoplePanel.close')}
        onClose={() => setPasswordTarget(null)}
        footer={
          <>
            <PrimaryButton
              label={t('mobilePeoplePanel.save')}
              disabled={temporaryPassword.length < 12}
              onPress={() => void resetPassword()}
            />
            <SecondaryButton
              label={t('mobilePeoplePanel.cancel')}
              onPress={() => setPasswordTarget(null)}
            />
          </>
        }
      >
        <Field
          label={t('mobilePeoplePanel.temporaryPassword')}
          value={temporaryPassword}
          onChangeText={setTemporaryPassword}
          secureTextEntry
          autoCapitalize="none"
        />
      </BottomSheet>
    </>
  );
}

function Summary({ icon: Icon, value, label }: { icon: LucideIcon; value: number; label: string }) {
  return (
    <View style={s.summaryItem} accessible accessibilityLabel={`${value} ${label}`}>
      <Icon size={20} strokeWidth={1.8} color={colors.ink3} />
      <Text style={s.summaryValue}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
}

function PersonCard({
  person,
  canManage,
  onEdit,
  onAccess,
  onResetPassword,
  onArchive,
}: {
  person: TrustedPerson;
  canManage: boolean;
  onEdit: () => void;
  onAccess: (action: 'disable' | 'enable' | 'restore') => void;
  onResetPassword: () => void;
  onArchive: () => void;
}) {
  const facts = [
    roleLabel(person.role),
    person.isEmergency ? t('mobilePeoplePanel.priorityContact') : null,
    person.accessDisabled ? t('mobilePeoplePanel.accessDisabled') : null,
    person.archived ? t('mobilePeoplePanel.archived') : null,
  ].filter(Boolean);
  return (
    <Card style={[s.person, (person.accessDisabled || person.archived) && s.personMuted]}>
      <View style={s.personHead}>
        <View style={s.avatar}>
          <Text style={s.avatarText}>
            {`${person.firstName[0] ?? ''}${person.lastName[0] ?? ''}`.toUpperCase()}
          </Text>
        </View>
        <View style={s.identity}>
          <Text style={s.name}>
            {person.firstName} {person.lastName}
          </Text>
          <Text style={s.muted}>
            {person.relation || t('mobilePeoplePanel.relationshipNotSpecified')}
          </Text>
        </View>
        {person.isEmergency ? (
          <View style={s.priority}>
            <BellRing size={16} strokeWidth={1.8} color={colors.ink2} />
            <Text style={s.priorityText}>{person.priority + 1}</Text>
          </View>
        ) : null}
      </View>

      <View>
        <Line icon={person.hasAccount ? ShieldCheck : UserRound} text={facts.join(' · ')} />
        {person.phone ? (
          <Line
            icon={Phone}
            text={person.phone}
            onPress={() => void Linking.openURL(`tel:${person.phone}`)}
          />
        ) : null}
        {person.email ? (
          <Line
            icon={Mail}
            text={person.email}
            onPress={() => void Linking.openURL(`mailto:${person.email}`)}
          />
        ) : null}
        {person.username ? <Line icon={CircleUserRound} text={`@${person.username}`} /> : null}
      </View>

      <View style={s.state}>
        <StateText
          label={
            person.hasAccount
              ? person.accessDisabled
                ? t('mobilePeoplePanel.accessSuspended')
                : t('mobilePeoplePanel.accessActive')
              : t('mobilePeoplePanel.contactOnly')
          }
          tone={person.accessDisabled ? 'alert' : person.hasAccount ? 'ok' : 'neutral'}
        />
        {person.isCurrentUser ? (
          <Text style={s.muted}>{t('mobilePeoplePanel.yourAccount')}</Text>
        ) : null}
      </View>

      {canManage && !person.isCurrentUser ? (
        <>
          <SecondaryButton label={t('mobilePeoplePanel.viewProfile')} onPress={onEdit} />
          <View style={s.actions}>
            {person.archived ? (
              <TextAction
                label={t('mobilePeoplePanel.restore')}
                onPress={() => onAccess('restore')}
              />
            ) : person.hasAccount ? (
              <TextAction
                label={
                  person.accessDisabled
                    ? t('mobilePeoplePanel.reactivate')
                    : t('mobilePeoplePanel.suspend')
                }
                onPress={() => onAccess(person.accessDisabled ? 'enable' : 'disable')}
              />
            ) : null}
            {person.hasAccount && !person.accessDisabled && !person.archived ? (
              <TextAction
                label={t('mobilePeoplePanel.resetThePassword')}
                onPress={onResetPassword}
              />
            ) : null}
            {!person.archived ? (
              <TextAction
                danger
                label={t('mobilePeoplePanel.archiveTheProfile')}
                onPress={onArchive}
              />
            ) : null}
          </View>
        </>
      ) : null}
    </Card>
  );
}

/** One fact about a person; a phone number or an address can be touched. */
function Line({
  icon: Icon,
  text,
  onPress,
}: {
  icon: LucideIcon;
  text: string;
  onPress?: () => void;
}) {
  const content = (
    <>
      <Icon size={20} strokeWidth={1.8} color={colors.ink3} />
      <Text style={[s.lineText, onPress && s.lineLink]}>{text}</Text>
    </>
  );
  if (!onPress) return <View style={s.line}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={text}
      onPress={onPress}
      style={({ pressed }) => [s.line, s.lineTouch, pressed && s.pressed]}
    >
      {content}
    </Pressable>
  );
}

const s = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingTop: 8, gap: 16 },
  pressed: { opacity: 0.55 },
  muted: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  notice: { color: colors.alert, fontSize: 15, lineHeight: 21 },
  error: { color: colors.alert, fontSize: 15, lineHeight: 21 },
  summary: { flexDirection: 'row', gap: 8, paddingHorizontal: 12 },
  summaryItem: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2 },
  summaryValue: { color: colors.ink, fontSize: 24, lineHeight: 30, fontWeight: '600' },
  summaryLabel: { color: colors.ink3, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  search: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, color: colors.ink, fontSize: 16 },
  person: { gap: 14 },
  personMuted: { opacity: 0.7 },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  avatarText: { color: colors.onDark, fontSize: 16, fontWeight: '600' },
  identity: { flex: 1, minWidth: 0, gap: 1 },
  name: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  priority: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  priorityText: { color: colors.ink2, fontSize: 15, fontWeight: '600' },
  line: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 12 },
  lineTouch: { minHeight: 44 },
  lineText: { flex: 1, color: colors.ink2, fontSize: 15, lineHeight: 21 },
  lineLink: { color: colors.blue, fontWeight: '600' },
  state: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 22, rowGap: 12 },
  field: { gap: 8 },
  fieldLabel: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
});
