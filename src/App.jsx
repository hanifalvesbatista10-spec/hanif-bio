import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import ConversionHomePage from "./pages/public/ConversionHomePage";
import SobrePage from "./pages/public/SobrePage";
import ContentListPage from "./pages/public/ContentListPage";
import ContentDetailPage from "./pages/public/ContentDetailPage";
import PublicProductPage from "./pages/public/PublicProductPage";
import MentorshipPage from "./pages/public/MentorshipPage";
import ThankYouPage from "./pages/public/ThankYouPage";
import EventPage from "./pages/public/EventPage";
import CertificateVerifyPage from "./pages/public/CertificateVerifyPage";
import PublicFormPage from "./pages/public/PublicFormPage";
import PublicResultPage from "./pages/public/PublicResultPage";
import FeedbackLinkPage from "./pages/public/FeedbackLinkPage";
import AffiliateApplyPage from "./pages/public/AffiliateApplyPage";
import AffiliatePortalPage from "./pages/public/AffiliatePortalPage";
import LoginPage from "./pages/auth/LoginPage";
import StudentLoginPage from "./pages/auth/StudentLoginPage";
import RegisterPage from "./pages/auth/RegisterPage";
import BlockedPage from "./pages/auth/BlockedPage";
import StudentCoursesPage from "./pages/student/StudentCoursesPage";
import CourseLessonsPage from "./pages/student/CourseLessonsPage";
import MeetingRoomPage from "./pages/student/MeetingRoomPage";
import RadarPage from "./pages/public/RadarPage";
import PrivacyPage from "./pages/public/PrivacyPage";
import CookieBanner from "./components/site/CookieBanner";
import MetaPixelTracker from "./components/site/MetaPixelTracker";
import StudentProfilePage from "./pages/student/StudentProfilePage";
import StudentConsultationPage from "./pages/student/StudentConsultationPage";
import StudentCertificatesPage from "./pages/student/StudentCertificatesPage";
import StudentActivitiesPage from "./pages/student/StudentActivitiesPage";
import StudentActivityPage from "./pages/student/StudentActivityPage";
import StudentActivityResultPage from "./pages/student/StudentActivityResultPage";
import StudentPracticePage from "./pages/student/StudentPracticePage";
import StudentStudyPage from "./pages/student/StudentStudyPage";
import StudentMyPerformancePage from "./pages/student/StudentMyPerformancePage";
import MemberLayout from "./components/member/MemberLayout";
import RecoverPasswordPage from "./pages/auth/RecoverPasswordPage";
import UpdatePasswordPage from "./pages/auth/UpdatePasswordPage";
import "./styles/auth-admin.css";

const AdminLayout = lazy(() => import("./components/admin/AdminLayout"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const FeedbacksPage = lazy(() => import("./pages/admin/FeedbacksPage"));
const FeedbackEditorPage = lazy(() => import("./pages/admin/FeedbackEditorPage"));
const ProductsPage = lazy(() => import("./pages/admin/ProductsPage"));
const ProductEditorPageV4 = lazy(() => import("./pages/admin/ProductEditorPageV4"));
const SiteSettingsPage = lazy(() => import("./pages/admin/SiteSettingsPage"));
const CertificatesPage = lazy(() => import("./pages/admin/CertificatesPage"));
const CertificateTemplateEditor = lazy(() => import("./pages/admin/CertificateTemplateEditor"));
const EventsPage = lazy(() => import("./pages/admin/EventsPage"));
const EventDetailPage = lazy(() => import("./pages/admin/EventDetailPage"));
const FormsPage = lazy(() => import("./pages/admin/FormsPage"));
const FormBuilderPage = lazy(() => import("./pages/admin/FormBuilderPage"));
const FormResultsPage = lazy(() => import("./pages/admin/FormResultsPage"));
const QuestionBankPage = lazy(() => import("./pages/admin/QuestionBankPage"));
const StudyTopicsPage = lazy(() => import("./pages/admin/StudyTopicsPage"));
const StudyTopicEditorPage = lazy(() => import("./pages/admin/StudyTopicEditorPage"));
const PartnersPage = lazy(() => import("./pages/admin/PartnersPage"));
const PartnerLayout = lazy(() => import("./components/partner/PartnerLayout"));
const PartnerComparePage = lazy(() => import("./pages/partner/PartnerComparePage"));
const FaqPage = lazy(() => import("./pages/admin/FaqPage"));
const ContentPage = lazy(() => import("./pages/admin/ContentPage"));
const ContentEditorPage = lazy(() => import("./pages/admin/ContentEditorPage"));
const LessonsPage = lazy(() => import("./pages/admin/LessonsPage"));
const AccessPage = lazy(() => import("./pages/admin/AccessPage"));
const OrdersPage = lazy(() => import("./pages/admin/OrdersPage"));
const CouponsPage = lazy(() => import("./pages/admin/CouponsPage"));
const MarketingPage = lazy(() => import("./pages/admin/MarketingPage"));
const FinancePage = lazy(() => import("./pages/admin/FinancePage"));
const MeetingsPage = lazy(() => import("./pages/admin/MeetingsPage"));
const AttendancePage = lazy(() => import("./pages/admin/AttendancePage"));
const ConsultationsPage = lazy(() => import("./pages/admin/ConsultationsPage"));
const LeadsPage = lazy(() => import("./pages/admin/LeadsPage"));
const SalesRecoveryPage = lazy(() => import("./pages/admin/SalesRecoveryPage"));
const AffiliatesPage = lazy(() => import("./pages/admin/AffiliatesPage"));
const CheckoutPage = lazy(() => import("./pages/public/CheckoutPage"));
const CheckoutThanksPage = lazy(() => import("./pages/public/CheckoutThanksPage"));
const UsersPage = lazy(() => import("./pages/admin/UsersPage"));
const StudentPerformancePage = lazy(() => import("./pages/admin/StudentPerformancePage"));
const ClassPerformancePage = lazy(() => import("./pages/admin/ClassPerformancePage"));
const MemberPreviewPage = lazy(() => import("./pages/admin/MemberPreviewPage"));
const LessonAuditPage = lazy(() => import("./pages/admin/LessonAuditPage"));
const CommentsPage = lazy(() => import("./pages/admin/CommentsPage"));

// Links antigos do Aulão Barro–CE continuam valendo (preservando ?origem=).
function LegacyEventRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/evento/aulao-aph-barro-2026${search}`} replace />;
}

function AdminFallback() {
  return <div className="auth-loading">Carregando painel administrativo...</div>;
}

function CheckoutFallback() {
  return <div className="auth-loading">Carregando...</div>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<ConversionHomePage />} />
          <Route path="/sobre" element={<SobrePage />} />
          <Route path="/conteudos" element={<ContentListPage />} />
          <Route path="/conteudos/:slug" element={<ContentDetailPage />} />
          <Route path="/privacidade" element={<PrivacyPage />} />
          <Route path="/radar" element={<RadarPage />} />
          <Route path="/radar/:id" element={<RadarPage />} />
          <Route path="/evento/aulao-barro" element={<LegacyEventRedirect />} />
          <Route path="/produto/evento-aulao-barro" element={<LegacyEventRedirect />} />
          <Route path="/evento/:slug" element={<EventPage />} />
          <Route path="/checkout/obrigado" element={<Suspense fallback={<CheckoutFallback />}><CheckoutThanksPage /></Suspense>} />
          <Route path="/checkout/:slug" element={<Suspense fallback={<CheckoutFallback />}><CheckoutPage /></Suspense>} />
          <Route path="/certificado" element={<CertificateVerifyPage />} />
          <Route path="/certificado/:code" element={<CertificateVerifyPage />} />
          <Route path="/produto/mentoria-aph" element={<MentorshipPage />} />
          <Route path="/produto/:slug" element={<PublicProductPage />} />
          <Route path="/obrigado/mentoria-aph" element={<ThankYouPage />} />
          <Route path="/f/:slug" element={<PublicFormPage />} />
          <Route path="/f/:slug/resultado/:token" element={<PublicResultPage />} />
          <Route path="/depoimento/:token" element={<FeedbackLinkPage />} />
          <Route path="/seja-afiliado" element={<AffiliateApplyPage />} />
          <Route path="/painel-afiliado" element={<AffiliatePortalPage />} />

          {/* Área do parceiro: só provas (pré e pós-testes). O banco isola tudo; aqui só muda o layout e a porta de entrada. */}
          <Route
            path="/parceiro"
            element={
              <ProtectedRoute partnerOnly redirectTo="/login">
                <Suspense fallback={<AdminFallback />}>
                  <PartnerLayout />
                </Suspense>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="provas" replace />} />
            <Route path="provas" element={<Suspense fallback={<AdminFallback />}><FormsPage /></Suspense>} />
            <Route path="provas/novo" element={<Suspense fallback={<AdminFallback />}><FormBuilderPage /></Suspense>} />
            <Route path="provas/:id" element={<Suspense fallback={<AdminFallback />}><FormBuilderPage /></Suspense>} />
            <Route path="provas/:id/resultados" element={<Suspense fallback={<AdminFallback />}><FormResultsPage /></Suspense>} />
            <Route path="comparar" element={<Suspense fallback={<AdminFallback />}><PartnerComparePage /></Suspense>} />
            <Route path="*" element={<Navigate to="provas" replace />} />
          </Route>

          <Route path="/admin/login" element={<LoginPage />} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute adminOnly>
                <Suspense fallback={<AdminFallback />}>
                  <AdminLayout />
                </Suspense>
              </ProtectedRoute>
            }
          >
            <Route
              index
              element={
                <Suspense fallback={<AdminFallback />}>
                  <AdminDashboard />
                </Suspense>
              }
            />
            <Route
              path="site"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <SiteSettingsPage />
                </Suspense>
              }
            />
            <Route
              path="feedbacks"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FeedbacksPage />
                </Suspense>
              }
            />
            <Route
              path="feedbacks/novo"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FeedbackEditorPage />
                </Suspense>
              }
            />
            <Route
              path="feedbacks/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FeedbackEditorPage />
                </Suspense>
              }
            />
            <Route
              path="produtos"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ProductsPage />
                </Suspense>
              }
            />
            <Route
              path="produtos/novo"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ProductEditorPageV4 />
                </Suspense>
              }
            />
            <Route
              path="produtos/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ProductEditorPageV4 />
                </Suspense>
              }
            />
            <Route
              path="certificados"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <CertificatesPage />
                </Suspense>
              }
            />
            <Route
              path="certificados/modelo/novo"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <CertificateTemplateEditor />
                </Suspense>
              }
            />
            <Route
              path="certificados/modelo/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <CertificateTemplateEditor />
                </Suspense>
              }
            />
            <Route path="inscricoes" element={<Navigate to="/admin/eventos" replace />} />
            <Route
              path="eventos"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <EventsPage />
                </Suspense>
              }
            />
            <Route
              path="eventos/novo"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <EventDetailPage />
                </Suspense>
              }
            />
            <Route
              path="eventos/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <EventDetailPage />
                </Suspense>
              }
            />
            <Route
              path="parceiros"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <PartnersPage />
                </Suspense>
              }
            />
            <Route
              path="formularios"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FormsPage />
                </Suspense>
              }
            />
            <Route
              path="banco-de-questoes"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <QuestionBankPage />
                </Suspense>
              }
            />
            <Route
              path="estudos-guiados"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <StudyTopicsPage />
                </Suspense>
              }
            />
            <Route
              path="estudos-guiados/novo"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <StudyTopicEditorPage />
                </Suspense>
              }
            />
            <Route
              path="estudos-guiados/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <StudyTopicEditorPage />
                </Suspense>
              }
            />
            <Route
              path="formularios/novo"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FormBuilderPage />
                </Suspense>
              }
            />
            <Route
              path="formularios/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FormBuilderPage />
                </Suspense>
              }
            />
            <Route
              path="formularios/:id/resultados"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FormResultsPage />
                </Suspense>
              }
            />
            <Route
              path="faq"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FaqPage />
                </Suspense>
              }
            />
            <Route
              path="conteudos"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ContentPage />
                </Suspense>
              }
            />
            <Route
              path="conteudos/novo"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ContentEditorPage />
                </Suspense>
              }
            />
            <Route
              path="conteudos/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ContentEditorPage />
                </Suspense>
              }
            />
            <Route
              path="aulas"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <LessonsPage />
                </Suspense>
              }
            />
            <Route
              path="acessos"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <AccessPage />
                </Suspense>
              }
            />
            <Route
              path="pedidos"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <OrdersPage />
                </Suspense>
              }
            />
            <Route
              path="cupons"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <CouponsPage />
                </Suspense>
              }
            />
            <Route
              path="leads"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <LeadsPage />
                </Suspense>
              }
            />
            <Route
              path="encontros"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <MeetingsPage />
                </Suspense>
              }
            />
            <Route
              path="presenca"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <AttendancePage />
                </Suspense>
              }
            />
            <Route
              path="consultorias"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ConsultationsPage />
                </Suspense>
              }
            />
            <Route
              path="financeiro"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <FinancePage />
                </Suspense>
              }
            />
            <Route
              path="marketing"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <MarketingPage />
                </Suspense>
              }
            />
            <Route
              path="recuperacao-de-vendas"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <SalesRecoveryPage />
                </Suspense>
              }
            />
            <Route
              path="afiliados"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <AffiliatesPage />
                </Suspense>
              }
            />
            <Route
              path="usuarios"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <UsersPage />
                </Suspense>
              }
            />
            <Route
              path="desempenho"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <ClassPerformancePage />
                </Suspense>
              }
            />
            <Route
              path="usuarios/:id"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <StudentPerformancePage />
                </Suspense>
              }
            />
            <Route
              path="area-de-membros"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <MemberPreviewPage />
                </Suspense>
              }
            />
            <Route
              path="auditoria"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <LessonAuditPage />
                </Suspense>
              }
            />
            <Route
              path="comentarios"
              element={
                <Suspense fallback={<AdminFallback />}>
                  <CommentsPage />
                </Suspense>
              }
            />
          </Route>

          <Route path="/login" element={<StudentLoginPage />} />
          <Route path="/cadastro" element={<RegisterPage />} />
          <Route path="/bloqueado" element={<BlockedPage />} />
          <Route path="/recuperar-senha" element={<RecoverPasswordPage />} />
          <Route path="/atualizar-senha" element={<UpdatePasswordPage />} />
          <Route
            path="/minha-area"
            element={
              <ProtectedRoute redirectTo="/login">
                <MemberLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<StudentCoursesPage />} />
            <Route path="atividades" element={<StudentActivitiesPage />} />
            <Route path="treino" element={<StudentPracticePage />} />
            <Route path="estudos" element={<StudentStudyPage />} />
            <Route path="desempenho" element={<StudentMyPerformancePage />} />
            <Route path="atividades/:slug" element={<StudentActivityPage />} />
            <Route path="atividades/:slug/resultado/:submissionId" element={<StudentActivityResultPage />} />
            <Route path="certificados" element={<StudentCertificatesPage />} />
            <Route path="consultoria" element={<StudentConsultationPage />} />
            <Route path="configuracoes" element={<StudentProfilePage />} />
            <Route path="meus-dados" element={<Navigate to="/minha-area/configuracoes?aba=dados" replace />} />
            <Route path="curso/:productId" element={<CourseLessonsPage />} />
            <Route path="encontro/:meetingId" element={<MeetingRoomPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <CookieBanner />
        <MetaPixelTracker />
      </AuthProvider>
    </BrowserRouter>
  );
}
