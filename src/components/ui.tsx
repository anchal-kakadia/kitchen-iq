import type { PropsWithChildren } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function Screen({ title, children }: PropsWithChildren<{ title: string }>) {
  return <SafeAreaView style={ui.screen}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={ui.content}>
    <Text style={ui.brand}>KITCHENIQ</Text><Text style={ui.title}>{title}</Text>{children}
  </ScrollView></SafeAreaView>;
}

export function Button({ label, onPress, disabled = false, busy = false }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }}
    disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [ui.button, (pressed || disabled || busy) && { opacity: 0.6 }]}>
    {busy ? <ActivityIndicator color="#1B3025" /> : <Text style={ui.buttonText}>{label}</Text>}
  </Pressable>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <><Text style={ui.label}>{label}</Text><TextInput accessibilityLabel={label}
    placeholderTextColor="#526358" {...props} style={[ui.input, props.style]} /></>;
}

export function ErrorMessage({ message }: { message: string | null }) {
  return message ? <Text accessibilityRole="alert" style={ui.error}>{message}</Text> : null;
}

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F5F7F0' },
  content: { padding: 24, gap: 14, flexGrow: 1 },
  brand: { color: '#4C6659', fontSize: 12, fontWeight: '700', letterSpacing: 1.2 },
  title: { color: '#1B3025', fontSize: 32, fontWeight: '700' },
  text: { color: '#526358', fontSize: 16, lineHeight: 24 },
  label: { color: '#1B3025', fontSize: 16, fontWeight: '600' },
  input: { backgroundColor: '#FFFFFF', borderColor: '#D8E2D4', borderWidth: 1, borderRadius: 12, minHeight: 50, padding: 14, fontSize: 16, color: '#1B3025' },
  button: { minHeight: 48, padding: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DCE9DA', borderColor: '#2D604D', borderWidth: 1, borderRadius: 12 },
  buttonText: { color: '#1B3025', fontSize: 16, fontWeight: '700' },
  error: { color: '#A13029', fontSize: 15, lineHeight: 22 },
  card: { padding: 18, borderRadius: 16, gap: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D8E2D4' },
});
