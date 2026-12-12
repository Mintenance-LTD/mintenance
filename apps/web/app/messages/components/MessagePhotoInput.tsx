'use client';

export function MessagePhotoInput({
  onPick,
  disabled,
}: {
  onPick: (file: File) => void;
  disabled: boolean;
}) {
  return (
    <label className='btn btn-secondary btn-sm cursor-pointer'>
      Attach photo
      <input
        type='file'
        accept='image/jpeg,image/png,image/webp,image/gif,image/heic'
        aria-label='Attach photo'
        className='sr-only'
        disabled={disabled}
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (file) onPick(file);
          input.value = '';
        }}
      />
    </label>
  );
}
