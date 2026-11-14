import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>K</Text>
        </View>

        <Text style={styles.eyebrow}>KITCHENIQ</Text>
        <Text style={styles.title}>Your kitchen, simplified.</Text>
        <Text style={styles.description}>
          Turn every grocery run into fresher meals, less waste, and one less thing to think about.
        </Text>

        <View style={styles.statusCard}>
          <Text style={styles.statusLabel}>READY WHEN YOU ARE</Text>
          <Text style={styles.statusText}>A few quick choices will shape your KitchenIQ plan.</Text>
        </View>

        <Link href="/sign-in" asChild>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressedButton]}>
            <Text style={styles.primaryButtonText}>Get started</Text>
          </Pressable>
        </Link>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7F0',
  },
  safeArea: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 16,
  },
  brandMark: {
    alignItems: 'center',
    backgroundColor: '#2D604D',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    marginBottom: 8,
    width: 56,
  },
  brandMarkText: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '700',
  },
  eyebrow: {
    color: '#4C6659',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  title: {
    color: '#1B3025',
    fontSize: 40,
    fontWeight: '700',
    letterSpacing: -1.2,
    lineHeight: 46,
  },
  description: {
    color: '#526358',
    fontSize: 17,
    lineHeight: 25,
    maxWidth: 340,
  },
  statusCard: {
    alignSelf: 'stretch',
    backgroundColor: '#E3EBDD',
    borderRadius: 18,
    gap: 6,
    marginTop: 20,
    padding: 20,
  },
  statusLabel: {
    color: '#4C6659',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  statusText: {
    color: '#1B3025',
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 23,
  },
  primaryButton: {
    alignItems: 'center',
    alignSelf: 'stretch',
    backgroundColor: '#DCE9DA',
    borderColor: '#2D604D',
    borderWidth: 1.5,
    borderRadius: 16,
    justifyContent: 'center',
    marginTop: 8,
    minHeight: 56,
  },
  primaryButtonText: {
    color: '#1B3025',
    fontSize: 17,
    fontWeight: '700',
  },
  pressedButton: {
    opacity: 0.82,
  },
});
