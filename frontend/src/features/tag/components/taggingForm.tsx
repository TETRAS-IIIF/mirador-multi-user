import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Grid,
  Paper,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMoreSharp';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import { lookingForTags } from '../api/lookingForTags.ts';
import { Manifest } from '../../manifest/types/types.ts';
import { tagging } from '../api/tagging.ts';
import { useEffect, useState } from 'react';
import { Tag, Tagging } from '../type.ts';
import { getTagsForObject } from '../api/getTagsForObject.ts';
import { removeTag } from '../api/RemoveTag.ts';
import { TagChip } from './TagChip.tsx';
import { OBJECT_TYPES } from '../../../utils/mmu_types.ts';
import { useTranslation } from 'react-i18next';
import { toastError } from '../../../utils/toastError.tsx';

interface ITaggingFormProps {
  object: { id: number };
  objectTypes: OBJECT_TYPES;
}

export const TaggingForm = ({ object, objectTypes }: ITaggingFormProps) => {
  const [selectedTag, setSelectedTag] = useState<Tag>();
  const [userInput, setUserInput] = useState('');
  const [tags, setTags] = useState<Tagging[]>([]);
  const { t } = useTranslation();
  const HandleLookingForTags = async (partialString: string) => {
    return await lookingForTags(partialString);
  };

  const HandleGetTags = async () => {
    const taggingsForObject = await getTagsForObject(object.id);
    setTags(taggingsForObject);
  };

  useEffect(() => {
    HandleGetTags();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, []);

  const getOptionLabelForTags = (option: Manifest): string => {
    return option.title;
  };

  const handleAddTag = async () => {
    const tagTitle = selectedTag ? selectedTag.title : userInput;
    try {
      await tagging(tagTitle, object.id);
    } catch (error) {
      console.error(error);
      // The search field keeps the tag: the user can send it again.
      toastError(t, {
        what: t('tagAddFailed', { tag: tagTitle }),
        error,
        inputKept: true,
        retry: handleAddTag,
      });
      return;
    }
    HandleGetTags();
  };

  const handleSetSelectedTag = (selectedTag: Tag) => {
    setSelectedTag(selectedTag);
  };

  const handleRemoveTag = async (tagTitle: string) => {
    try {
      await removeTag(tagTitle, objectTypes, object.id);
    } catch (error) {
      console.error(error);
      toastError(t, {
        what: t('tagRemoveFailed', { tag: tagTitle }),
        error,
        retry: () => handleRemoveTag(tagTitle),
      });
      return;
    }
    HandleGetTags();
  };

  return (
    <Accordion
      component={Paper}
      elevation={1}
      sx={{ minHeight: '55px', width: '100%' }}
    >
      <AccordionSummary
        expandIcon={<ExpandMoreIcon />}
        aria-controls="metadata-content"
        id="metadata-header"
      >
        <Typography variant="h6">Tagging</Typography>
      </AccordionSummary>
      <AccordionDetails style={{ maxHeight: '400px', overflowY: 'auto' }}>
        <form
          style={{ width: '100%', marginBottom: '10px' }}
          onSubmit={() => console.log('taggingFormSubmit')}
        >
          <Grid>
            <SearchBar
              setUserInput={setUserInput}
              label={'Tagging'}
              handleAdd={handleAddTag}
              getOptionLabel={getOptionLabelForTags}
              fetchFunction={HandleLookingForTags}
              actionButtonLabel={'ADD'}
              setSearchedData={handleSetSelectedTag}
            />
          </Grid>
        </form>
        <Grid container spacing={2}>
          {tags.map((tagging) => (
            <Grid key={tagging.tagId}>
              <TagChip tag={tagging.tag} handleRemoveTag={handleRemoveTag} />
            </Grid>
          ))}
        </Grid>
      </AccordionDetails>
    </Accordion>
  );
};
