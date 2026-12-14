import React from 'react';
import { useAccounts } from "@/state/accounts";
import { useTheme } from "@/theme";
import { useResponsive } from "@/theme/responsive";
import { useWdkAccount } from "@/wdk/hooks/useWalletData";
import { View } from "react-native";
import { Text } from "./Text";
import { ScannerButton } from "./ScanButton";

export function DefaultHeader() {
    const theme = useTheme();
    const { moderateScale } = useResponsive();
    const activeIndex = useAccounts((s) => s.activeIndex);
    const account = useWdkAccount();
    return (
        // Header: account selector + scan
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: theme.layout.screenPaddingH, marginTop: theme.layout.screenPaddingTop }}>
            {/* For now limit user to only one account */}
            <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
            >
                <View
                    style={{
                        width: moderateScale(32),
                        height: moderateScale(32),
                        borderRadius: moderateScale(16),
                        backgroundColor: theme.colors.brand,
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <Text variant="label" color="white" style={{ fontWeight: '700', fontSize: moderateScale(13) }}>
                        {activeIndex + 1}
                    </Text>
                </View>
                <Text variant="body">{account.data?.name ?? 'Account 1'}</Text>
            </View>
            <View style={{ flexDirection: 'row' }}>
                <ScannerButton/>
            </View>
        </View>
    );
}