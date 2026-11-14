import { router } from 'expo-router';
import { Host, Picker, Row } from '@expo/ui';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useOnboarding } from '@/features/onboarding/onboarding-context';
import {
  COOKING_TIME_OPTIONS,
  CUISINE_OPTIONS,
  formatCookingTimeRange,
  OTHER_CUISINE,
} from '@/features/onboarding/preferences';

export default function OnboardingProfileScreen() {
  const { profile, setCustomCuisine, setPrepTime, toggleCuisine } = useOnboarding();
  const hasStandardCuisine = profile.cuisines.some((cuisine) => cuisine !== OTHER_CUISINE);
  const hasCustomCuisine =
    profile.cuisines.includes(OTHER_CUISINE) && profile.customCuisine.trim().length > 0;
  const canFinish = hasStandardCuisine || hasCustomCuisine;
  const otherCuisineSelected = profile.cuisines.includes(OTHER_CUISINE);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.progress}>STEP 2 OF 3</Text>
        <Text style={styles.title}>Let&apos;s make suggestions feel like you.</Text>
        <Text style={styles.description}>Pick the cuisines you enjoy and your usual time to cook.</Text>

        <Text style={styles.sectionTitle}>Cuisines you&apos;d like to see</Text>
        <View style={styles.chipList}>
          {CUISINE_OPTIONS.map((cuisine) => {
            const isSelected = profile.cuisines.includes(cuisine);

            return (
              <Pressable
                key={cuisine}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                onPress={() => toggleCuisine(cuisine)}
                style={({ pressed }) => [
                  styles.chip,
                  isSelected && styles.chipSelected,
                  pressed && styles.chipPressed,
                ]}>
                <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>{cuisine}</Text>
              </Pressable>
            );
          })}
        </View>

        {otherCuisineSelected ? (
          <View style={styles.customCuisineSection}>
            <Text style={styles.customCuisineLabel}>Tell us the cuisine you&apos;re looking for</Text>
            <TextInput
              accessibilityLabel="Other cuisine"
              autoCapitalize="words"
              onChangeText={setCustomCuisine}
              placeholder="For example, Persian or Ethiopian"
              placeholderTextColor="#6B7B70"
              style={styles.customCuisineInput}
              value={profile.customCuisine}
            />
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Usual time to cook</Text>
        <Text style={styles.sectionHint}>Roll to set the range you normally have available.</Text>
        <View style={styles.durationCard}>
          <View style={styles.durationLabels}>
            <Text style={styles.durationLabel}>From</Text>
            <Text style={styles.durationLabel}>To</Text>
          </View>
          <Host colorScheme="light" matchContents={{ vertical: true }} seedColor="#2D604D" style={styles.pickerHost}>
            <Row alignment="center" spacing={0} style={styles.pickerRow}>
              <Picker
                appearance="wheel"
                onValueChange={(minimumMinutes) =>
                  setPrepTime({
                    minimumMinutes,
                    maximumMinutes: Math.max(minimumMinutes, profile.prepTime.maximumMinutes),
                  })
                }
                selectedValue={profile.prepTime.minimumMinutes}
                testID="cooking-time-minimum-picker">
                {COOKING_TIME_OPTIONS.map((minutes) => (
                  <Picker.Item key={minutes} label={`${minutes} min`} value={minutes} />
                ))}
              </Picker>
              <Picker
                appearance="wheel"
                onValueChange={(maximumMinutes) =>
                  setPrepTime({
                    minimumMinutes: Math.min(profile.prepTime.minimumMinutes, maximumMinutes),
                    maximumMinutes,
                  })
                }
                selectedValue={profile.prepTime.maximumMinutes}
                testID="cooking-time-maximum-picker">
                {COOKING_TIME_OPTIONS.map((minutes) => (
                  <Picker.Item key={minutes} label={`${minutes} min`} value={minutes} />
                ))}
              </Picker>
            </Row>
          </Host>
          <Text style={styles.durationSummary}>{formatCookingTimeRange(profile.prepTime)} is your usual range</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!canFinish}
          onPress={() => router.push('/household-settings')}
          style={({ pressed }) => [
            styles.primaryButton,
            !canFinish && styles.disabledButton,
            pressed && canFinish && styles.chipPressed,
          ]}>
          <Text style={styles.primaryButtonText}>Continue</Text>
        </Pressable>

        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backButtonText}>Back</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: '#F5F7F0',
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 28,
    paddingVertical: 32,
  },
  progress: {
    color: '#4C6659',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginBottom: 20,
  },
  title: {
    color: '#1B3025',
    fontSize: 31,
    fontWeight: '700',
    letterSpacing: -0.8,
    lineHeight: 38,
  },
  description: {
    color: '#526358',
    fontSize: 16,
    lineHeight: 24,
    marginTop: 12,
  },
  sectionTitle: {
    color: '#1B3025',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 32,
  },
  chipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 14,
  },
  chip: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E2D4',
    borderRadius: 99,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  chipSelected: {
    backgroundColor: '#E3EBDD',
    borderColor: '#2D604D',
  },
  chipPressed: {
    opacity: 0.82,
  },
  chipText: {
    color: '#3B5043',
    fontSize: 15,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: '#1B3025',
  },
  customCuisineSection: {
    marginTop: 16,
  },
  customCuisineLabel: {
    color: '#3B5043',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  customCuisineInput: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E2D4',
    borderRadius: 12,
    borderWidth: 1,
    color: '#1B3025',
    fontSize: 16,
    minHeight: 52,
    paddingHorizontal: 14,
  },
  sectionHint: {
    color: '#526358',
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8,
  },
  durationCard: {
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E2D4',
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 14,
    overflow: 'hidden',
    paddingTop: 14,
  },
  durationLabels: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 22,
  },
  durationLabel: {
    color: '#4C6659',
    fontSize: 13,
    fontWeight: '600',
  },
  pickerHost: {
    height: 148,
    marginTop: 2,
    width: '100%',
  },
  pickerRow: {
    height: 148,
    width: '100%',
  },
  durationSummary: {
    color: '#1B3025',
    fontSize: 15,
    fontWeight: '700',
    paddingBottom: 16,
    textAlign: 'center',
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#2D604D',
    borderRadius: 16,
    justifyContent: 'center',
    marginTop: 36,
    minHeight: 56,
  },
  disabledButton: {
    backgroundColor: '#A8B9AD',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  backButton: {
    alignItems: 'center',
    marginTop: 18,
    minHeight: 44,
  },
  backButtonText: {
    color: '#4C6659',
    fontSize: 16,
    fontWeight: '600',
  },
});
