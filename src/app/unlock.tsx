import React, { useEffect, useState } from 'react';
import { View, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Fingerprint, Lock, LockIcon, LockKeyholeIcon } from 'lucide-react-native';
import { Screen, Text, Button, TextField } from '@/components';
import { useTheme } from '@/theme';
import { useResponsive } from '@/theme/responsive';
import { useWalletActions } from '@/wdk/hooks/useWalletActions';
import { verifyAppPassword } from '@/wdk/passwordVault';
import { usePasswordSession } from '@/state/passwordSession';
import { onAuthStateChanged, signInWithEmailAndPassword, User } from 'firebase/auth';
import { auth } from '@/state/firebase';
import * as LocalAuthentication from 'expo-local-authentication';

// Must match welcome.tsx's LOGO_ASPECT_RATIO — same logo asset, smaller size.
const LOGO_ASPECT_RATIO = 2.79;
const LOGO_MAX_WIDTH = 360;

/**
 * Unlock — matches the prototype's `unlock` screen: centered hero (logo,
 * lock-circle icon, title, body), a password field, and a bottom-pinned
 * "Unlock wallet" button.
 */
export default function Unlock() {
  const router = useRouter();
  const theme = useTheme();
  const { wp, moderateScale } = useResponsive();
  const { unlock } = useWalletActions();
  const setSessionPassword = usePasswordSession((s) => s.setPassword);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const logoWidth = Math.min(wp(40), LOGO_MAX_WIDTH);
  const logoHeight = logoWidth / LOGO_ASPECT_RATIO;

  const [user, setUser] = useState<User | null | undefined>(undefined); // undefined = still checking

  useEffect(() => {
    return onAuthStateChanged(auth, setUser); // returns the unsubscribe function
  }, []);

  const [hasAuthHardware, setHasAuthHardware] = useState<boolean>(false);

  useEffect(() => {
    // 1. Check if the device has biometric hardware
    LocalAuthentication.hasHardwareAsync().then(async (e) => {
      // 2. Check if the user has fingerprints or FaceID enrolled
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      setHasAuthHardware(e && isEnrolled);
      console.log("Hardware state", { hardware: e, isEnrolled });
    });
  }, []);

  const doBioAuth = async () => {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Authenticate with Face ID / Fingerprint',
        fallbackLabel: 'Use Passcode',
        disableDeviceFallback: false,
      });

      if (!result.success) return;

      await unlock();
      router.replace('/(app)/(tabs)/wallet');
    } catch (e: any) {
      setError(e?.message ?? 'Unlock failed');
    } finally {
      setBusy(false);
    }
  };

  const doUnlock = async () => {
    setError(null);
    if (!email) {
      setError('Enter your email');
      return;
    }
    if (!password) {
      setError('Enter your password');
      return;
    }
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (e: any) {
      setError('Failed to sign in. Please check your email and password.');
      return;
    } finally {
      setBusy(false);
    }
    try {
      const valid = await verifyAppPassword(password);
      if (!valid) {
        setError('Incorrect password');
        return;
      }
      await unlock();
      setSessionPassword(password);
      router.replace('/(app)/(tabs)/wallet');
    } catch (e: any) {
      setError(e?.message ?? 'Unlock failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <View style={{ flex: 1, justifyContent: 'center', paddingVertical: 24 }}>
        <Image
          source={require('@/../assets/images/simpletask-logo.png')}
          style={{ width: logoWidth, height: logoHeight, alignSelf: 'center', marginBottom: 20 }}
          resizeMode="contain"
        />
        <View
          style={{
            width: moderateScale(72),
            height: moderateScale(72),
            borderRadius: moderateScale(36),
            backgroundColor: theme.colors.brandTint,
            alignItems: 'center',
            justifyContent: 'center',
            alignSelf: 'center',
            marginBottom: 20,
          }}
        >
          <LockKeyholeIcon size={moderateScale(34)} color={theme.colors.brand} />
        </View>

        <Text variant="h1" center>Welcome back</Text>
        <Text variant="body" color="textSecondary" center style={{ marginTop: 4 }}>
          Enter your username and password{user && hasAuthHardware ? " or validate biometrics" : ""} to unlock your wallet.
        </Text>

        {user && hasAuthHardware ? (
          <TouchableOpacity style={styles.loginBtn} onPress={doBioAuth}>
            <Fingerprint color="white" size={24} />
            <Text style={styles.loginText}>Authenticate with biometrics</Text>
          </TouchableOpacity>) : null
        }
      </View>


      <TextField
        label="Email"
        placeholder="Enter email"
        textContentType="emailAddress"
        value={email}
        onChangeText={setEmail}
      />

      <TextField
        label="Password"
        placeholder="Enter password"
        secureTextEntry
        textContentType="password"
        value={password}
        onChangeText={setPassword}
      />

      {error ? <Text variant="small" color="error" style={{ marginTop: 8 }}>{error}</Text> : null}

      <View style={{ marginTop: 'auto' }}>
        <Button label="Unlock wallet" onPress={doUnlock} loading={busy} disabled={!password} />
      </View>
    </Screen>
  );
}
const styles = StyleSheet.create({
  container: { flex: 1, padding: 30, justifyContent: 'center', backgroundColor: '#fff' },
  loginBtn: { flexDirection: 'row', justifyContent: 'center', gap: 8, backgroundColor: '#007AFF', padding: 18, borderRadius: 12, alignItems: 'center', marginTop: 10 },
  loginText: { color: 'white', fontWeight: 'bold', fontSize: 16 },
});