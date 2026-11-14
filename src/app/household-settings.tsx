import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { Button, ErrorMessage, Field, Screen, ui } from '@/components/ui';
import { useOnboarding } from '@/features/onboarding/onboarding-context';
import { AGE_GROUPS, ALLERGENS, DIETS, WEEKDAYS, type HouseholdPerson } from '@/features/onboarding/profile-types';
import { toggleSelection } from '@/features/onboarding/selection';

export default function HouseholdSettingsScreen() {
  const { profile, saveProfile } = useOnboarding();
  const [members, setMembers] = useState(profile.members);
  const [diets, setDiets] = useState(profile.dietaryPatterns);
  const [bodyGoals, setBodyGoals] = useState(profile.bodyGoals);
  const [budget, setBudget] = useState(profile.budgetWeekly?.toString() ?? '');
  const [cheatDays, setCheatDays] = useState(profile.cheatDays);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  function updateMember(index: number, patch: Partial<HouseholdPerson>) {
    setMembers((current) => current.map((member, position) => position === index ? { ...member, ...patch } : member));
  }
  async function save() {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      await saveProfile({ ...profile, members, dietaryPatterns: diets, bodyGoals, budgetWeekly: budget.trim() ? Number(budget) : null, cheatDays });
      router.replace('/pantry');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save preferences. Please try again.'); }
    finally { pending.current = false; setBusy(false); }
  }
  return <Screen title="Your household">
    <Text style={ui.text}>Tell us who you cook for. Allergies apply to each person; check packaged-food labels when cooking. Preferences support meal filtering and are not medical advice.</Text>
    <Choices label="Household dietary patterns" options={DIETS} selected={diets} disabled={busy} onToggle={(value) => setDiets(toggleSelection(diets, value))} />
    <Field label="Body goals (optional)" value={bodyGoals} onChangeText={setBodyGoals} maxLength={200} editable={!busy} />
    <Field label="Weekly food budget (USD, optional)" value={budget} onChangeText={setBudget} keyboardType="decimal-pad" editable={!busy} />
    <Choices label="Flexible meal days (optional)" options={WEEKDAYS} selected={cheatDays} disabled={busy} onToggle={(value) => setCheatDays(toggleSelection(cheatDays, value))} />
    <Text style={ui.text}>Flexible days change meal variety, never allergy restrictions.</Text>
    {members.map((member, index) => <View key={index} style={ui.card}>
      <Field label={`Member ${index + 1} name`} value={member.name} onChangeText={(name) => updateMember(index, { name })} maxLength={80} editable={!busy} />
      <Choices label="Age group" options={AGE_GROUPS} selected={[member.ageGroup]} disabled={busy} onToggle={(ageGroup) => updateMember(index, { ageGroup: ageGroup as HouseholdPerson['ageGroup'] })} />
      <Choices label={`Allergens for ${member.name || 'this member'}`} options={ALLERGENS} selected={member.allergens} disabled={busy} onToggle={(value) => updateMember(index, { allergens: toggleSelection(member.allergens, value) })} />
      <Choices label="Member dietary patterns" options={DIETS} selected={member.dietaryPatterns} disabled={busy} onToggle={(value) => updateMember(index, { dietaryPatterns: toggleSelection(member.dietaryPatterns, value) })} />
      <Field label="Other allergies or dietary restrictions" value={member.notes} onChangeText={(notes) => updateMember(index, { notes })} maxLength={500} multiline editable={!busy} />
      {members.length > 1 && <Button label={`Remove member ${index + 1}`} disabled={busy} onPress={() => setMembers(members.filter((_, position) => position !== index))} />}
    </View>)}
    <Button label="Add household member" disabled={busy || members.length >= 20} onPress={() => setMembers([...members, { name: '', ageGroup: 'Adult', allergens: [], dietaryPatterns: [], notes: '' }])} />
    <ErrorMessage message={error} />
    <Button label="Save my kitchen" busy={busy} onPress={() => void save()} />
    <Button label="Back" disabled={busy} onPress={() => router.back()} />
  </Screen>;
}

function Choices({ label, options, selected, onToggle, disabled }: {
  label: string; options: readonly string[]; selected: string[]; onToggle: (value: string) => void; disabled: boolean;
}) {
  return <View style={{ gap: 8 }}><Text style={ui.label}>{label}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {options.map((option) => <Button key={option} label={`${selected.includes(option) ? '✓ ' : ''}${option}`} disabled={disabled} onPress={() => onToggle(option)} />)}
  </View></View>;
}
