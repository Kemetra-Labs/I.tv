# The app uses no reflection, serialization library or JNI; R8 defaults are enough.
# Keep line numbers out of the release build (no crash reporting is shipped anyway).
-renamesourcefileattribute SourceFile
