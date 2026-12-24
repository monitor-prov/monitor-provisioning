import { RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { ThemeProvider } from './components/provider/theme-provider';
import { AuthProvider } from './context/AuthContext';
import { KawalDataProvider } from './context/KawalDataContext';
import AppUpdateModal from './components/shared/AppUpdateModal';
import IdleSessionGuard from './components/shared/IdleSessionGuard';
import router from './routes/Router';
import './css/globals.css';

function App() {
  return (
    <ThemeProvider defaultTheme="light" storageKey="orderadmin_theme">
      <AuthProvider>
        <KawalDataProvider>
          <RouterProvider router={router} />
          <AppUpdateModal />
          <IdleSessionGuard />
          <Toaster position="top-right" richColors closeButton />
        </KawalDataProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
