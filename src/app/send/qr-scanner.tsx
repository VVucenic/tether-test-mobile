import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import { Button, Screen } from '@/components';
import { useTheme } from '@/theme';
import { router } from 'expo-router';
import { parseEip681Request } from '@tetherto/wdk-utils';
import { parseEip681 } from '@/wdk/parseEIP681';
import { ASSETS } from '@/wdk/networks';

export default function QRScannerScreen() {
  const theme = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);

  // Permissions are still loading
  if (!permission) {
    return <View />;
  }

  // Permissions have not been granted yet
  if (!permission.granted) {
    return (
      <Screen edges={['right', 'left']}>
        <View style={styles.container}>
          <Text style={{ color: theme.colors.textPrimary, textAlign: 'center' }}>We need your permission to show the camera</Text>
          <Button onPress={requestPermission} label="Grant Permission" />
        </View>
      </Screen>
    );
  }

  const handleBarCodeScanned = ({ type, data }: BarcodeScanningResult) => {
    setScanned(true);
    const request = parseEip681(data);
    console.log("Request", request);
    var receiver = request.target;
    var value = request.value?.toString();
    var tokenId = 'ethereum';
    for (const arg of request.args) {
      if (arg.type === 'address') {
        receiver = arg.value.toString();
        const asset = ASSETS.find((asset) => asset.getContractAddress()?.toUpperCase() === request.target.toUpperCase())
        tokenId = asset?.getId() ?? 'ethereum';
      } else if (arg.type === 'uint256') {
        value = `${arg.value}`;
      }
    }
    console.log("params", { value, tokenId });
    router.replace({
      pathname: `/send/amount`,
      params: {
        tokenId,
        target: request.target,
        chainId: request.chainId,
        value: value,
        receiver: receiver,

      },
    });
  };

  return (
    <Screen noPadding>
      <CameraView
        style={styles.camera}
        facing="back"
        barcodeScannerSettings={{
          barcodeTypes: ['qr'], // Restrict to QR codes for faster detection
        }}
        onBarcodeScanned={scanned ? undefined : handleBarCodeScanned}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
  },
  message: {
    textAlign: 'center',
    paddingBottom: 10,
  },
  camera: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    bottom: 40,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(0,0,0,0.8)',
    padding: 20,
    borderRadius: 10,
    alignItems: 'center',
  },
  resultText: {
    color: 'white',
    fontSize: 16,
    marginBottom: 10,
  },
});
