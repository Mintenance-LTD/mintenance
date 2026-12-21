import { StackActions } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryClient';
import React, { useRef } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import type { ModalStackParamList } from '../navigation/types';
import { useServiceRequestForm } from './service-request/useServiceRequestForm';
import { CategoryPicker } from './service-request/CategoryPicker';
import { ServiceForm } from './service-request/ServiceForm';
import { PhoneVerificationModal } from '../components/verification/PhoneVerificationModal';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';

interface Props {
  navigation: NativeStackNavigationProp<ModalStackParamList, 'ServiceRequest'>;
  route: RouteProp<ModalStackParamList, 'ServiceRequest'>;
}

const ServiceRequestScreen: React.FC<Props> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const [choosingCategory, setChoosingCategory] = React.useState(false);
  // Discard-prompt — the form's own state lives inside
  // `useServiceRequestForm`. We need `allowExit()` callable from the
  // form's success path (to bypass the prompt on a posted-OK
  // navigation), but `useUnsavedChanges` needs `isDirty` which is
  // derived from the form's state — so we forward through a ref to
  // dodge the chicken-and-egg.
  const allowExitRef = useRef<() => void>(() => {});
  const queryClient = useQueryClient();
  const form = useServiceRequestForm((jobId) => {
    allowExitRef.current();
    queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
    queryClient.invalidateQueries({ queryKey: ['property-jobs'] });
    const { routes, index } = navigation.getState();
    const previous = routes[index - 1];
    if (previous?.name === 'QuickJobPost') {
      navigation.dispatch(
        StackActions.popTo('QuickJobPost', {
          ...previous.params,
          postedId: jobId,
        })
      );
    } else {
      navigation
        .getParent()
        ?.dispatch(
          StackActions.popTo('Main', {
            screen: 'JobsTab',
            params: {
              screen: 'JobDetails',
              params: { jobId, justPosted: true },
            },
          })
        );
    }
  });

  const isDirty = !!(
    form.hasEdits ||
    form.description ||
    form.selectedSubcategory ||
    form.photos.length > 0
  );
  allowExitRef.current = useUnsavedChanges(isDirty);

  const handleAddProperty = () => {
    navigation.goBack();
    setTimeout(() => {
      (navigation as { navigate: (...args: unknown[]) => void }).navigate(
        'Main',
        {
          screen: 'ProfileTab',
          params: { screen: 'AddProperty' },
        }
      );
    }, 300);
  };

  if (!form.selectedCategory || choosingCategory) {
    return (
      <CategoryPicker
        onBack={() => navigation.goBack()}
        onSelect={(category) => {
          if (category.id !== form.selectedCategory?.id)
            form.handleCategorySelect(category);
          setChoosingCategory(false);
        }}
        headerPaddingTop={insets.top}
      />
    );
  }

  return (
    <>
      <ServiceForm
        roomIds={form.roomIds}
        onRoomChange={form.setRoomIds}
        category={form.selectedCategory}
        selectedSubcategory={form.selectedSubcategory}
        title={form.title}
        description={form.description}
        location={form.location}
        priority={form.priority}
        photos={form.photos}
        loading={form.loading}
        selectedProperty={form.selectedProperty}
        properties={form.properties}
        headerPaddingTop={insets.top}
        onBack={() => setChoosingCategory(true)}
        onSubcategorySelect={form.handleSubcategorySelect}
        onPropertySelect={form.chooseProperty}
        onAddProperty={handleAddProperty}
        onTitleChange={form.setTitle}
        onDescriptionChange={form.setDescription}
        onLocationChange={form.setLocation}
        onPriorityChange={form.setPriority}
        onAddPhoto={form.showImagePickerOptions}
        onRemovePhoto={form.removePhoto}
        onSubmit={form.handleSubmit}
      />
      <PhoneVerificationModal
        visible={form.phoneVerification.visible}
        onClose={form.phoneVerification.close}
        onVerified={form.phoneVerification.handleVerified}
      />
    </>
  );
};

export default ServiceRequestScreen;
