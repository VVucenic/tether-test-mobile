import React from 'react';
import { useTheme } from "@/theme";
import { useResponsive } from "@/theme/responsive";
import { useRouter } from "expo-router";
import { ScanLine } from "lucide-react-native";
import { Pressable } from "react-native";


export function ScannerButton() {
    const theme = useTheme();
    const router = useRouter();
    const { moderateScale } = useResponsive();

    return (
        <Pressable
            onPress={() => { router.push("/send/qr-scanner") }}
            style={{
                width: moderateScale(36),
                height: moderateScale(36),
                borderRadius: moderateScale(18),
                alignItems: 'center',
                justifyContent: 'center',
                opacity: 0.6, // increased from 0.4 — was reading as too faint/dull
            }}
        >
            <ScanLine size={moderateScale(20)} color={theme.colors.textPrimary} />
        </Pressable>
    );
}