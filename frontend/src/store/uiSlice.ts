import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export type ToastVariant = "success" | "error" | "info" | "warning";

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

export interface UiState {
  sidebarOpen: boolean;
  sidebarCollapsed: boolean;
  selectedEmailIds: string[];
  toasts: ToastItem[];
}

const initialState: UiState = {
  sidebarOpen: false,
  sidebarCollapsed: false,
  selectedEmailIds: [],
  toasts: [],
};

export const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    setSidebarOpen(state, action: PayloadAction<boolean>) {
      state.sidebarOpen = action.payload;
    },
    toggleSidebarOpen(state) {
      state.sidebarOpen = !state.sidebarOpen;
    },
    setSidebarCollapsed(state, action: PayloadAction<boolean>) {
      state.sidebarCollapsed = action.payload;
    },
    toggleEmailSelection(state, action: PayloadAction<string>) {
      const id = action.payload;
      if (state.selectedEmailIds.includes(id)) {
        state.selectedEmailIds = state.selectedEmailIds.filter((item) => item !== id);
      } else {
        state.selectedEmailIds.push(id);
      }
    },
    setSelectedEmailIds(state, action: PayloadAction<string[]>) {
      state.selectedEmailIds = action.payload;
    },
    clearSelectedEmailIds(state) {
      state.selectedEmailIds = [];
    },
    addToast(state, action: PayloadAction<Omit<ToastItem, "id"> & { id?: string }>) {
      const id = action.payload.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      state.toasts.push({
        id,
        title: action.payload.title,
        description: action.payload.description,
        variant: action.payload.variant,
      });
    },
    dismissToast(state, action: PayloadAction<string>) {
      state.toasts = state.toasts.filter((t) => t.id !== action.payload);
    },
  },
});

export const {
  setSidebarOpen,
  toggleSidebarOpen,
  setSidebarCollapsed,
  toggleEmailSelection,
  setSelectedEmailIds,
  clearSelectedEmailIds,
  addToast,
  dismissToast,
} = uiSlice.actions;

export default uiSlice.reducer;
