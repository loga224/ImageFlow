"""ImageFlow virtual modality simulator (non-clinical).

Sends prepared, fictional DICOM studies with real DICOM C-STORE. It does not simulate
imaging physics, and it never declares a study complete: completeness is verified
against what the PACS actually holds.
"""

__version__ = "1.0.0rc1"
