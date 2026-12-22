import type {
  CompleteDeliveryBody,
  CourierWork,
  DeliveryDetail,
  DeliveryTrail,
  DispatchBoard,
  DispatchCandidate,
  DispatchSettings,
  DispatchSettingsBody,
  FailDeliveryBody,
  LocationBody,
  Courier,
  CourierApplicationBody,
  CourierDetail,
  CourierHome,
  CourierPage,
  CourierTransitionBody,
  DocumentBody,
  DocumentLink,
  DocumentReviewBody,
  DocumentUploadSignature,
  ListCouriersQuery,
  ListShiftsQuery,
  Shift,
  ShiftBody,
  ShiftTemplate,
  ShiftTemplateBody,
  UpdateCourierProfileBody,
  UpdateShiftBody,
  WorkforceStats,
  Zone,
  ZoneBody,
} from '@dishpatch/contracts';
import { baseApi } from './base-api';

const L = '/logistics';

/** Couriers, zones and shifts (logistics-service → workforce): ops console and courier app. */
export const logisticsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    // ---- Ops console ----
    workforceStats: build.query<WorkforceStats, void>({
      query: () => `${L}/ops/stats`,
      providesTags: ['Couriers', 'Shifts'],
    }),
    listCouriers: build.query<CourierPage, ListCouriersQuery>({
      query: (params) => ({ url: `${L}/ops/couriers`, params }),
      providesTags: ['Couriers'],
    }),
    getCourier: build.query<CourierDetail, string>({
      query: (id) => `${L}/ops/couriers/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Couriers', id }],
    }),
    transitionCourier: build.mutation<CourierDetail, CourierTransitionBody & { id: string }>({
      query: ({ id, ...body }) => ({
        url: `${L}/ops/couriers/${id}/transitions`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Couriers', 'Shifts'],
    }),
    setCourierNotes: build.mutation<CourierDetail, { id: string; opsNotes: string | null }>({
      query: ({ id, opsNotes }) => ({
        url: `${L}/ops/couriers/${id}/notes`,
        method: 'PUT',
        body: { opsNotes },
      }),
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Couriers', id }],
    }),
    reviewDocument: build.mutation<CourierDetail, DocumentReviewBody & { documentId: string }>({
      query: ({ documentId, ...body }) => ({
        url: `${L}/ops/documents/${documentId}/review`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: ['Couriers'],
    }),
    opsDocumentLink: build.mutation<DocumentLink, string>({
      query: (documentId) => `${L}/ops/documents/${documentId}/link`,
    }),

    opsZones: build.query<Zone[], void>({
      query: () => `${L}/ops/zones`,
      providesTags: ['Zones'],
    }),
    createZone: build.mutation<Zone, ZoneBody>({
      query: (body) => ({ url: `${L}/ops/zones`, method: 'POST', body }),
      invalidatesTags: ['Zones'],
    }),
    updateZone: build.mutation<Zone, ZoneBody & { id: string }>({
      query: ({ id, ...body }) => ({ url: `${L}/ops/zones/${id}`, method: 'PUT', body }),
      invalidatesTags: ['Zones', 'Shifts', 'Couriers'],
    }),

    shiftTemplates: build.query<ShiftTemplate[], string | undefined>({
      query: (zoneId) => ({ url: `${L}/ops/shift-templates`, params: zoneId ? { zoneId } : {} }),
      providesTags: ['ShiftTemplates'],
    }),
    createShiftTemplate: build.mutation<ShiftTemplate, ShiftTemplateBody>({
      query: (body) => ({ url: `${L}/ops/shift-templates`, method: 'POST', body }),
      invalidatesTags: ['ShiftTemplates'],
    }),
    updateShiftTemplate: build.mutation<ShiftTemplate, ShiftTemplateBody & { id: string }>({
      query: ({ id, ...body }) => ({ url: `${L}/ops/shift-templates/${id}`, method: 'PUT', body }),
      invalidatesTags: ['ShiftTemplates'],
    }),
    deleteShiftTemplate: build.mutation<void, string>({
      query: (id) => ({ url: `${L}/ops/shift-templates/${id}`, method: 'DELETE' }),
      invalidatesTags: ['ShiftTemplates'],
    }),

    listShifts: build.query<Shift[], ListShiftsQuery>({
      query: (params) => ({ url: `${L}/ops/shifts`, params }),
      providesTags: ['Shifts'],
    }),
    createShift: build.mutation<Shift, ShiftBody>({
      query: (body) => ({ url: `${L}/ops/shifts`, method: 'POST', body }),
      invalidatesTags: ['Shifts'],
    }),
    updateShift: build.mutation<Shift, UpdateShiftBody & { id: string }>({
      query: ({ id, ...body }) => ({ url: `${L}/ops/shifts/${id}`, method: 'PUT', body }),
      invalidatesTags: ['Shifts'],
    }),
    generateWeek: build.mutation<{ created: number }, { zoneId: string; weekStart: string }>({
      query: (body) => ({ url: `${L}/ops/shifts/generate`, method: 'POST', body }),
      invalidatesTags: ['Shifts'],
    }),
    publishShifts: build.mutation<{ published: number }, string[]>({
      query: (shiftIds) => ({ url: `${L}/ops/shifts/publish`, method: 'POST', body: { shiftIds } }),
      invalidatesTags: ['Shifts'],
    }),
    cancelShift: build.mutation<Shift, string>({
      query: (id) => ({ url: `${L}/ops/shifts/${id}/cancel`, method: 'POST' }),
      invalidatesTags: ['Shifts'],
    }),
    deleteShift: build.mutation<void, string>({
      query: (id) => ({ url: `${L}/ops/shifts/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Shifts'],
    }),
    assignCourier: build.mutation<Shift, { shiftId: string; courierId: string }>({
      query: ({ shiftId, courierId }) => ({
        url: `${L}/ops/shifts/${shiftId}/assignments`,
        method: 'POST',
        body: { courierId },
      }),
      invalidatesTags: ['Shifts'],
    }),
    unassignCourier: build.mutation<Shift, { shiftId: string; courierId: string }>({
      query: ({ shiftId, courierId }) => ({
        url: `${L}/ops/shifts/${shiftId}/assignments/${courierId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Shifts'],
    }),

    // ---- Dispatch (ops) ----
    dispatchBoard: build.query<DispatchBoard, string | undefined>({
      query: (zoneId) => ({ url: `${L}/ops/dispatch`, params: zoneId ? { zoneId } : {} }),
      providesTags: ['Dispatch'],
    }),
    delivery: build.query<DeliveryDetail, string>({
      query: (id) => `${L}/ops/deliveries/${id}`,
      providesTags: ['Dispatch'],
    }),
    deliveryTrail: build.query<DeliveryTrail, string>({
      query: (id) => `${L}/ops/deliveries/${id}/trail`,
    }),
    deliveryCandidates: build.query<DispatchCandidate[], string>({
      query: (id) => `${L}/ops/deliveries/${id}/candidates`,
      providesTags: ['Dispatch'],
    }),
    assignDelivery: build.mutation<DeliveryDetail, { id: string; courierId: string }>({
      query: ({ id, courierId }) => ({
        url: `${L}/ops/deliveries/${id}/assign`,
        method: 'POST',
        body: { courierId },
      }),
      invalidatesTags: ['Dispatch', 'Couriers'],
    }),
    unassignDelivery: build.mutation<DeliveryDetail, string>({
      query: (id) => ({ url: `${L}/ops/deliveries/${id}/unassign`, method: 'POST' }),
      invalidatesTags: ['Dispatch', 'Couriers'],
    }),
    deliveryProof: build.mutation<DocumentLink, string>({
      query: (id) => `${L}/ops/deliveries/${id}/proof`,
    }),
    dispatchSettings: build.query<DispatchSettings, void>({
      query: () => `${L}/ops/dispatch/settings`,
      providesTags: ['DispatchSettings'],
    }),
    setDispatchSettings: build.mutation<DispatchSettings, DispatchSettingsBody>({
      query: (body) => ({ url: `${L}/ops/dispatch/settings`, method: 'PUT', body }),
      invalidatesTags: ['DispatchSettings'],
    }),

    // ---- Courier jobs ----
    courierWork: build.query<CourierWork, void>({
      query: () => `${L}/courier/work`,
      providesTags: ['CourierWork'],
    }),
    shareLocation: build.mutation<void, LocationBody>({
      query: (body) => ({ url: `${L}/courier/location`, method: 'PUT', body }),
    }),
    respondToOffer: build.mutation<CourierWork, { offerId: string; accept: boolean }>({
      query: ({ offerId, accept }) => ({
        url: `${L}/courier/offers/${offerId}/${accept ? 'accept' : 'decline'}`,
        method: 'POST',
      }),
      invalidatesTags: ['CourierWork', 'CourierSelf'],
    }),
    jobStep: build.mutation<
      CourierWork,
      { id: string; step: 'arrived-pickup' | 'picked-up' | 'arrived-dropoff' }
    >({
      query: ({ id, step }) => ({ url: `${L}/courier/deliveries/${id}/${step}`, method: 'POST' }),
      invalidatesTags: ['CourierWork'],
    }),
    signProofUpload: build.mutation<DocumentUploadSignature, string>({
      query: (id) => ({ url: `${L}/courier/deliveries/${id}/proof/signature`, method: 'POST' }),
    }),
    completeDelivery: build.mutation<CourierWork, CompleteDeliveryBody & { id: string }>({
      query: ({ id, ...body }) => ({
        url: `${L}/courier/deliveries/${id}/complete`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CourierWork', 'CourierSelf'],
    }),
    failDelivery: build.mutation<CourierWork, FailDeliveryBody & { id: string }>({
      query: ({ id, ...body }) => ({
        url: `${L}/courier/deliveries/${id}/fail`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CourierWork', 'CourierSelf'],
    }),
    releaseDelivery: build.mutation<CourierWork, { id: string; note?: string }>({
      query: ({ id, note }) => ({
        url: `${L}/courier/deliveries/${id}/release`,
        method: 'POST',
        body: { note },
      }),
      invalidatesTags: ['CourierWork', 'CourierSelf'],
    }),

    // ---- Courier app ----
    courierZones: build.query<Zone[], void>({
      query: () => `${L}/zones`,
      providesTags: ['Zones'],
    }),
    myCourier: build.query<Courier, void>({
      query: () => `${L}/courier/me`,
      providesTags: ['CourierSelf'],
    }),
    applyToDeliver: build.mutation<Courier, CourierApplicationBody>({
      query: (body) => ({ url: `${L}/courier/application`, method: 'POST', body }),
      invalidatesTags: ['CourierSelf'],
    }),
    updateMyCourier: build.mutation<Courier, UpdateCourierProfileBody>({
      query: (body) => ({ url: `${L}/courier/me`, method: 'PATCH', body }),
      invalidatesTags: ['CourierSelf'],
    }),
    signDocumentUpload: build.mutation<DocumentUploadSignature, void>({
      query: () => ({ url: `${L}/courier/me/documents/signature`, method: 'POST' }),
    }),
    addDocument: build.mutation<Courier, DocumentBody>({
      query: (body) => ({ url: `${L}/courier/me/documents`, method: 'POST', body }),
      invalidatesTags: ['CourierSelf'],
    }),
    myDocumentLink: build.mutation<DocumentLink, string>({
      query: (documentId) => `${L}/courier/me/documents/${documentId}/link`,
    }),
    courierHome: build.query<CourierHome, void>({
      query: () => `${L}/courier/home`,
      providesTags: ['CourierSelf'],
    }),
    signUpForShift: build.mutation<CourierHome, string>({
      query: (shiftId) => ({ url: `${L}/courier/shifts/${shiftId}/signup`, method: 'POST' }),
      invalidatesTags: ['CourierSelf'],
    }),
    dropShift: build.mutation<CourierHome, string>({
      query: (shiftId) => ({ url: `${L}/courier/shifts/${shiftId}/signup`, method: 'DELETE' }),
      invalidatesTags: ['CourierSelf'],
    }),
    clockIn: build.mutation<CourierHome, string>({
      query: (shiftId) => ({ url: `${L}/courier/shifts/${shiftId}/clock-in`, method: 'POST' }),
      invalidatesTags: ['CourierSelf', 'CourierWork'],
    }),
    clockOut: build.mutation<CourierHome, void>({
      query: () => ({ url: `${L}/courier/clock-out`, method: 'POST' }),
      invalidatesTags: ['CourierSelf', 'CourierWork'],
    }),
    setAvailability: build.mutation<CourierHome, 'available' | 'break'>({
      query: (availability) => ({
        url: `${L}/courier/availability`,
        method: 'PUT',
        body: { availability },
      }),
      invalidatesTags: ['CourierSelf', 'CourierWork'],
    }),
  }),
});

export const {
  useWorkforceStatsQuery,
  useListCouriersQuery,
  useGetCourierQuery,
  useTransitionCourierMutation,
  useSetCourierNotesMutation,
  useReviewDocumentMutation,
  useOpsDocumentLinkMutation,
  useOpsZonesQuery,
  useCreateZoneMutation,
  useUpdateZoneMutation,
  useShiftTemplatesQuery,
  useCreateShiftTemplateMutation,
  useUpdateShiftTemplateMutation,
  useDeleteShiftTemplateMutation,
  useListShiftsQuery,
  useCreateShiftMutation,
  useUpdateShiftMutation,
  useGenerateWeekMutation,
  usePublishShiftsMutation,
  useCancelShiftMutation,
  useDeleteShiftMutation,
  useAssignCourierMutation,
  useUnassignCourierMutation,
  useCourierZonesQuery,
  useMyCourierQuery,
  useApplyToDeliverMutation,
  useUpdateMyCourierMutation,
  useSignDocumentUploadMutation,
  useAddDocumentMutation,
  useMyDocumentLinkMutation,
  useCourierHomeQuery,
  useSignUpForShiftMutation,
  useDropShiftMutation,
  useClockInMutation,
  useClockOutMutation,
  useSetAvailabilityMutation,
  useDispatchBoardQuery,
  useDeliveryQuery,
  useDeliveryTrailQuery,
  useDeliveryCandidatesQuery,
  useAssignDeliveryMutation,
  useUnassignDeliveryMutation,
  useDeliveryProofMutation,
  useDispatchSettingsQuery,
  useSetDispatchSettingsMutation,
  useCourierWorkQuery,
  useShareLocationMutation,
  useRespondToOfferMutation,
  useJobStepMutation,
  useSignProofUploadMutation,
  useCompleteDeliveryMutation,
  useFailDeliveryMutation,
  useReleaseDeliveryMutation,
} = logisticsApi;
