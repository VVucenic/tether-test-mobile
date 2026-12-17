import { AssetIcon, DefaultHeader, LoadingState, Screen, Text } from "@/components";
import { UserCoupon } from "@/data/api/model/response/user-coupon";
import { couponUsed, getUserCoupons } from "@/data/api/user";
import { useAccounts } from "@/state/accounts";
import { useTheme } from "@/theme";
import { useResponsive } from "@/theme/responsive";
import { ASSETS, NETWORKS } from "@/wdk/networks";
import { redeemCoupon } from "@/wdk/useSend";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount } from "@tetherto/wdk-react-native-core";
import { useFocusEffect } from "expo-router";
import { TicketCheck, TicketX } from "lucide-react-native";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

export default function CouponsHome() {
    const theme = useTheme();
    const UTILITY_TOKEN_ID = "utl-ethereum";
    const asset = ASSETS.find((a) => a.getId() === UTILITY_TOKEN_ID);
    const activeIndex = useAccounts((s) => s.activeIndex);
    const assetAccount = useAccount({ network: asset?.getNetwork() ?? 'ethereum', accountIndex: activeIndex });
    const [sendError, setSendError] = useState<string | null>(null);

    const queryClient = useQueryClient();
    const { data: coupons, refetch, isLoading, error } = useQuery({
        queryKey: ['coupons'],
        queryFn: getUserCoupons,
    });

    var handlingInProgress = false;

    const claimCoupon = async (couponKey: string) => {
        if (handlingInProgress) {
            return;
        }
        handlingInProgress = true;
        const chainId = NETWORKS.find((e) => e.network === 'ethereum')?.evm.chainId;
        if (!chainId) {
            setSendError("Unable to select chain");
            handlingInProgress = false;
            return;
        }
        if (!coupons) {
            setSendError("Coupons not fetched");
            handlingInProgress = false;
            return;
        }
        const couponIndex = coupons?.findIndex((c) => c.key === couponKey);
        if (couponIndex === -1) {
            setSendError("Unable to find coupon");
            handlingInProgress = false;
            return;
        }
        const redeemerAddress = assetAccount.address;
        if (!redeemerAddress) {
            setSendError("Unable to get address");
            handlingInProgress = false;
            return;
        }
        const result = await redeemCoupon(assetAccount, {
            contract: coupons[couponIndex].contract,
            to: redeemerAddress,
            couponKey: couponKey,
            chainId: chainId,
        });
        if (result.error) {
            setSendError(result.error);
            handlingInProgress = false;
            return;
        }
        setSendError(null);
        handlingInProgress = false;
        console.log("Coupon claimed");
        const updateCoupon = await couponUsed(coupons[couponIndex].coupon);
        queryClient.setQueryData(['coupons'], (oldData: UserCoupon[]) => {
            return oldData.map((old) =>
                old.coupon === updateCoupon.coupon ? { ...updateCoupon } : old,
            );
        });
    };

    useFocusEffect(
        useCallback(() => {
            refetch();
            setSendError(null);
        }, [refetch]),
    );

    return (
        <Screen noPadding edges={['top']}>
            <DefaultHeader />
            <View style={(isLoading || error || (!coupons || coupons.length <= 0)) ? { flex: 1, justifyContent: 'center', alignItems: 'center' } : {}}>
                {isLoading && <LoadingState message="Loading coupons" />}
                {error && <Text> Error: {error.message} </Text>}
                {(!isLoading && (!coupons || coupons.length <= 0)) && <Text> NO COUPONS </Text>}
            </View>
            {(coupons && coupons.length > 0) && <ScrollView
                contentContainerStyle={{
                    padding: theme.layout.screenPaddingH,
                    paddingTop: theme.layout.screenPaddingTop,
                    flexGrow: 1,
                }}
                showsVerticalScrollIndicator={false}
            >

                {/* Coupons */}
                <Text variant="label" style={{ marginBottom: 4, fontWeight: 'bold', marginTop: 10 }}>Coupons</Text>
                <View>
                    {coupons?.map((coupon, i) => (
                        <CouponRow
                            key={coupon.coupon}

                            symbol="UTL"
                            network="ethereum"
                            amount={coupon.fullAmount}
                            coupon={coupon.coupon}
                            wasUsed={coupon.wasUsed}
                            couponKey={coupon.key}
                            isLast={coupons.length === i + 1}
                            claimCoupon={claimCoupon}
                        />
                    ))}
                </View>

                {sendError ? (
                    <Text variant="small" color="error" style={{ marginTop: 8 }}>{sendError}</Text>
                ) : null}
            </ScrollView>}
        </Screen>)
}


function CouponRow({
    symbol,
    network,
    amount,
    coupon,
    wasUsed,
    couponKey,
    isLast,
    claimCoupon
}: {
    symbol: string,
    network: string,
    amount: number,
    coupon: string,
    couponKey: string,
    wasUsed: boolean,
    isLast: boolean,
    claimCoupon: (couponKey: string) => Promise<void>
}) {

    const theme = useTheme();
    const { moderateScale } = useResponsive();
    const [isLoading, setIsLoading] = useState(false);
    const iconSize = moderateScale(38);

    const handleOnPress = async () => {
        if (isLoading || wasUsed) return;
        setIsLoading(true);
        await claimCoupon(couponKey);
        setIsLoading(false);
    };

    if (isLoading) {
        return (<View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: moderateScale(12),
                borderBottomWidth: isLast ? 0 : 1,
                borderBottomColor: theme.colors.border,
            }}>
            <AssetIcon symbol={symbol} network={network} size={iconSize} showChainBadge={false} />
            <View style={{ flex: 1 }}>
                <Text variant="tokenName">{symbol}</Text>
                <Text variant="small" color="textSecondary">{coupon}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
                <Text variant="tokenName">{amount}</Text>
                <ActivityIndicator />
            </View>
        </View>);
    }

    return (
        <Pressable
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: moderateScale(12),
                borderBottomWidth: isLast ? 0 : 1,
                borderBottomColor: theme.colors.border,
            }}
            android_ripple={{ color: 'rgba(0, 0, 0, 0.2)', borderless: false }}
            onPress={handleOnPress}
        >
            <AssetIcon symbol={symbol} network={network} size={iconSize} showChainBadge={false} />
            <View style={{ flex: 1 }}>
                <Text variant="tokenName">{symbol}</Text>
                <Text variant="small" color="textSecondary">{coupon}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
                <Text variant="tokenName">{amount}</Text>
                {wasUsed ? (
                    <TicketCheck size={moderateScale(20)} color="#00FF00" />
                ) : (
                    <TicketX size={moderateScale(20)} color="#FF0000" />
                )}

            </View>
        </Pressable>
    );
}