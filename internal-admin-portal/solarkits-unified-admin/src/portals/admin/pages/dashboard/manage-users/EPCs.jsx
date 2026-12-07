// EPCs.jsx
import { useEffect, useState } from "react";
import axios from "axios";
import ReactCountryFlag from "react-country-flag";
import { FaBuilding, FaGlobe } from "react-icons/fa";

import DropdownWithSearchInput from "@/components/DropdownWithSearchInput";
import EPCsIndia from "./epcs/EPCsIndia";
import { authHeaderObj } from "@/app/authHeader";
import PageHeader from "@/components/PageHeader";


const API_URL = import.meta.env.VITE_API_URL;

export default function EPCs({ moduleUniqueId }) {
    const [countries, setCountries] = useState([]);
    const [selectedCountry, setSelectedCountry] = useState(null);
    const [loading, setLoading] = useState(true);
    const [countryDetails, setCountryDetails] = useState(null);

    // Fetch Countries
    useEffect(() => {
        const fetchCountries = async () => {
            try {
                setLoading(true);
                const res = await axios.get(
                    `${API_URL}/geolocation/active-countries?unique_id=${moduleUniqueId}&req_for=view`,
                    { headers: { ...authHeaderObj() } }
                );

                const formatted = res.data.countries.map((c) => ({
                    text: (
                        <span className="flex items-center gap-2">
                            <ReactCountryFlag
                                countryCode={c.iso2}
                                svg
                                className="w-5 h-5 rounded-sm object-cover"
                            />
                            <span className="">{c.name}</span>
                        </span>
                    ),
                    value: c.id,
                    iso2: c.iso2,
                    name: c.name
                }));

                setCountries(formatted);

                // Auto-select first country if available
                if (formatted.length > 0 && !selectedCountry) {
                    setSelectedCountry(formatted[0].value);
                    setCountryDetails(formatted[0]);
                }
            } catch (err) {
                console.error("Country fetch error", err);
            } finally {
                setLoading(false);
            }
        };

        fetchCountries();
    }, [moduleUniqueId]);

    // Update country details when selection changes
    useEffect(() => {
        if (selectedCountry && countries.length > 0) {
            const details = countries.find(c => c.value === selectedCountry);
            setCountryDetails(details);
        }
    }, [selectedCountry, countries]);

    return (
        <div className="space-y-4">
            {/* Compact Top Country Bar */}
            <div className="bg-surface border border-border rounded-2xl px-4 py-3 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    {countryDetails ? (
                        <ReactCountryFlag
                            countryCode={countryDetails.iso2}
                            svg
                            className="w-7 h-7 rounded-md shadow-xs shrink-0"
                        />
                    ) : (
                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
                            <FaGlobe size={16} />
                        </div>
                    )}
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-sm font-black text-text-primary">EPC Management</h1>
                            {countryDetails && (
                                <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-black uppercase tracking-wider">
                                    {countryDetails.name}
                                </span>
                            )}
                            <span className="text-[11px] text-text-muted hidden md:inline">
                                • {countries.length} Active {countries.length === 1 ? "Country" : "Countries"}
                            </span>
                        </div>
                        <p className="text-xs text-text-secondary hidden sm:block">
                            Manage EPC companies and state territories across countries.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto">
                    <a
                        href="/admin-panel/product-configurations/project-types"
                        className="px-3 py-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold whitespace-nowrap transition-colors"
                    >
                        Industry & Kit Preference Settings
                    </a>
                    <div className="w-full sm:w-56 shrink-0">
                        <DropdownWithSearchInput
                            value={selectedCountry}
                            onChange={(val) => setSelectedCountry(val)}
                            options={countries}
                            placeholder={loading ? "Loading countries..." : "Select Country"}
                            searchPlaceholder="Search countries..."
                            disabled={loading}
                            className="bg-surface border-border"
                        />
                    </div>
                </div>
            </div>

            {/* Country-specific EPC Component */}
            {selectedCountry ? (
                <EPCsIndia
                    moduleUniqueId={moduleUniqueId}
                    countryId={selectedCountry}
                    countryDetails={countryDetails}
                />
            ) : (
                <div className="card shadow-sm p-12 text-center">
                    <FaGlobe className="mx-auto text-5xl text-text-secondary mb-4" />
                    <h3 className="text-xl font-semibold text-text-primary mb-2">No Country Selected</h3>
                    <p className="text-text-secondary max-w-md mx-auto">
                        Please select a country from the dropdown above to start managing EPC companies.
                    </p>
                </div>
            )}
        </div>
    );
}