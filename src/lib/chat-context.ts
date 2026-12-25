"use client";

import { createContext, use } from "react";

// What a component of an app's own may need from the chat around it, such as a
// form that sends what the user typed to the backend.

export const ThreadIdContext = createContext<string | null>(null);
export const FetchContext = createContext<typeof fetch>((...args) => fetch(...args));

/** The id of the open conversation, for a component in an answer. Null outside a chat. */
export const useThreadId = () => use(ThreadIdContext);

/** fetch as the chat's backend sends with it: with the token of the host page, or of the session. */
export const useChatFetch = () => use(FetchContext);
