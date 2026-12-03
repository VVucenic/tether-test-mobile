import axios from "axios";
import UserCreatedData from "./model/requests/create-user-data";
import { getAuth } from "firebase/auth";

export async function createUserData(data: UserCreatedData): Promise<void> {
    const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
    const auth = getAuth();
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