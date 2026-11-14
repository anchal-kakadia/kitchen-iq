import { router } from 'expo-router';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useOnboarding } from '@/features/onboarding/onboarding-context';

const goals = [
  'Use groceries before they spoil',
  'Decide what to cook',
  'Spend more intentionally',
];

export default function OnboardingGoalsScreen() {
  const { profile, toggleGoal } = useOnboarding();
  const canContinue = profile.goals.length > 0;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.progress}>STEP 1 OF 3</Text>
        <Text style={styles.title}>What would make your kitchen life easier?</Text>
        <Text style={styles.description}>
          Choose everything that feels true today. You can change these choices later.
        </Text>

        <View style={styles.optionList}>
          {goals.map((goal) => {
            const isSelected = profile.goals.includes(goal);

            return (
              <Pressable
                key={goal}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                onPress={() => toggleGoal(goal)}
                style={({ pressed }) => [
                  styles.option,
                  isSelected && styles.optionSelected,
                  pressed && styles.optionPressed,
                ]}>
                <View style={[styles.checkmark, isSelected && styles.checkmarkSelected]}>
                  {isSelected && <Text style={styles.checkmarkText}>✓</Text>}
                </View>
                <Text style={styles.optionText}>{goal}</Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!canContinue}
          onPress={() => router.push('/onboarding-profile')}
          style={({ pressed }) => [
            styles.primaryButton,
            !canContinue && styles.disabledButton,
            pressed && canContinue && styles.pressedButton,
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
  optionList: {
    gap: 12,
    marginTop: 36,
  },
  option: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#D8E2D4',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 14,
    minHeight: 72,
    paddingHorizontal: 18,
  },
  optionSelected: {
    backgroundColor: '#E3EBDD',
    borderColor: '#2D604D',
  },
  optionPressed: {
    opacity: 0.82,
  },
  checkmark: {
    alignItems: 'center',
    borderColor: '#9FB6A7',
    borderRadius: 10,
    borderWidth: 1.5,
    height: 20,
    justifyContent: 'center',
    width: 20,
  },
  checkmarkSelected: {
    backgroundColor: '#2D604D',
    borderColor: '#2D604D',
  },
  checkmarkText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 16,
  },
  optionText: {
    color: '#1B3025',
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#2D604D',
    borderRadius: 16,
    justifyContent: 'center',
    marginTop: 'auto',
    minHeight: 56,
  },
  disabledButton: {
    backgroundColor: '#A8B9AD',
  },
  pressedButton: {
    opacity: 0.82,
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
