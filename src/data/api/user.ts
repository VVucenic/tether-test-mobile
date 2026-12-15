import axios from "axios";
import UserCreatedData from "./model/requests/create-user-data";
import { UserCoupon } from "./model/response/user-coupon";
import { auth } from "@/state/firebase";
import { UserBackupData } from "./model/requests/user-backup";

export async function createUserData(data: UserCreatedData): Promise<void> {
    const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
    const user = auth.currentUser;
    if (!user) {
        throw new Error("User is not authenticated");
    }
    const token = await user.getIdToken();
    await axios.post(`${API_BASE_URL}/user/createUserData`,
        data,
        {
            headers: {
                'Content-Type': 'application/json',
                authorization: `Bearer ${token}`,
            },
        }
    );
}

export async function uploadBackupData(data: UserBackupData): Promise<void> {
    const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
    const user = auth.currentUser;
    if (!user) {
        throw new Error("User is not authenticated");
    }
    const token = await user.getIdToken();
    await axios.post(`${API_BASE_URL}/user/createBackup`,
        data,
        {
            headers: {
                'Content-Type': 'application/json',
                authorization: `Bearer ${token}`,
            },
        }
    );
}

export async function getUserCoupons(): Promise<UserCoupon[]> {
    const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
    const user = auth.currentUser;
    if (!user) {
        throw new Error("User is not authenticated");
    }
    const token = await user.getIdToken();
    const response = await axios.get(`${API_BASE_URL}/user/coupons`,
        {
            headers: {
                'Content-Type': 'application/json',
                authorization: `Bearer ${token}`,
            },
        }
    );
    if (response.status !== 200) throw Error("Failed to fetch data");

    return response.data;
}

export async function couponUsed(coupon: string): Promise<UserCoupon> {
    const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
    const user = auth.currentUser;
    if (!user) {
        throw new Error("User is not authenticated");
    }
    const token = await user.getIdToken();
    const response = await axios.put(`${API_BASE_URL}/user/coupon`,
        {
            coupon,
        },
        {
            headers: {
                'Content-Type': 'application/json',
                authorization: `Bearer ${token}`,
            },
        }
    );
    if (response.status !== 200) throw Error("Failed to fetch data");

    return response.data;
}