import type { UseFormRegister, FieldErrors } from 'react-hook-form';
import type { RegisterFormData } from './useRegisterSubmit';
import { Field } from './RegisterField';

export function AgencyFields({
  staff,
  onChange,
  register,
  errors,
  isReady,
}: {
  staff: boolean;
  onChange: (staff: boolean) => void;
  register: UseFormRegister<RegisterFormData>;
  errors: FieldErrors<RegisterFormData>;
  isReady: boolean;
}) {
  return (
    <>
      <fieldset className='mb-5'>
        <legend className='mb-2 text-sm font-semibold'>
          What would you like to do?
        </legend>
        {['Set up an agency', 'Join my team'].map((label, i) => (
          <label
            className='flex min-h-10 items-center gap-2 text-sm'
            key={label}
          >
            <input
              type='radio'
              name='agency-action'
              checked={staff === (i === 1)}
              onChange={() => onChange(i === 1)}
              disabled={!isReady}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {staff ? (
        <p className='mb-4 text-sm leading-6'>
          Use the address on your team invitation. After verification, open the
          invitation and accept it. Your agency covers access.
        </p>
      ) : (
        <>
          <Field
            id='reg-company'
            label='Agency name'
            error={errors.agency?.name?.message}
          >
            <input
              id='reg-company'
              className='field'
              placeholder='Your letting agency'
              autoComplete='organization'
              readOnly={!isReady}
              maxLength={100}
              aria-invalid={!!errors.agency?.name}
              {...register('agency.name')}
            />
          </Field>
          <Field
            id='reg-portfolioSize'
            label='How many properties do you manage?'
            error={errors.agency?.portfolioSize?.message}
          >
            <input
              id='reg-portfolioSize'
              type='number'
              inputMode='numeric'
              min='1'
              max='9999999'
              className='field'
              placeholder='Number of properties'
              readOnly={!isReady}
              aria-invalid={!!errors.agency?.portfolioSize}
              {...register('agency.portfolioSize', {
                setValueAs: (n: string) => Number(n),
              })}
            />
          </Field>
        </>
      )}
    </>
  );
}
